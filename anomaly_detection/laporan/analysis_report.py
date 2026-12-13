"""
Analisis dan insight proyek, sebagai bahan laporan akhir.

Jalankan:  python -m anomaly_detection.laporan.analysis_report        (sesudah train_baseline.py dan train_final_calibrated.py)
Hasil:     output/model/grafik/*.png          9 grafik
           output/model/analisis_*.csv        tabel (FP, FN, confusion, ROI, sensitivitas, titik impas, ambang,
                                              degradasi, prekursor, fitur penting)

Isi
  1. Ringkasan model: baseline vs final, pemeriksaan target
  2. Analisis FP/FN: setiap alarm palsu Merah dan kejadian terlewat, dengan konteks sensor dan kategori penyebab
  3. Simulasi ROI dengan batas rendah, nilai dasar, dan batas tinggi UB sesuai tabel asumsi biaya
  4. Analisis sensitivitas: tornado parameter ROI, titik impas, dan kurva ambang
  5. Insight pola degradasi: lintasan sensor menjelang 4 kegagalan, kejadian prekursor, fitur penting

Angka kinerja yang dipakai ROI berasal dari status sistem hybrid final pada validasi walk-forward
(kolom status_final di output/model/prediksi_walkforward.parquet), bukan dari model yang dilatih ulang pada seluruh data.
"""
import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from anomaly_detection.common.model_utils import MODEL_DIR, OUTPUT_DIR, CHART_DIR, COLORS, FEATURES, FINAL_DIR, RUL_CAP, ensure_dirs, load_tables, row_labels
from anomaly_detection.common.evaluation import TEST_WEEKS, evaluate, persist_alarm, to_episodes
from anomaly_detection.preprocessing.preprocess_dataprep import FAILURES
from anomaly_detection.preprocessing.preprocess_iforest import EVENTS, MAINTENANCE_GAPS, MARGIN

MAY = pd.Timestamp("2020-05-01")
LABELED_MONTHS = 4.0  # April-Juli: periode 16 kejadian diberi label.
OBSERVED_MONTHS = 7.0  # Februari-Agustus: periode 4 kegagalan resmi.
# ---------------------------------------------------------------------------
# Nilai biaya mengikuti tabel asumsi UB pada milestone.
# ---------------------------------------------------------------------------
FAILURES_PER_UNIT_YEAR = len(FAILURES) / OBSERVED_MONTHS * 12
DOWNTIME_HOURS_PER_FAILURE = (
    (FAILURES["end"] - FAILURES["start"]).dt.total_seconds().mean() / 3600
)
ROI_SCENARIOS = {
    "Batas rendah": {
        "kegagalan_per_unit_tahun": FAILURES_PER_UNIT_YEAR,
        "downtime_jam_per_kegagalan": DOWNTIME_HOURS_PER_FAILURE,
        "biaya_downtime_per_jam": 0.2,
        "biaya_perbaikan_darurat": 2,
        "biaya_perbaikan_terencana": 0.8,
        "biaya_inspeksi": 0.05,
        "interval_penggantian_bulan": 12,
        "biaya_penggantian_preventif": 1,
        "kegagalan_lolos_preventif": 0.1,
        "biaya_sistem": 0.5,
    },
    "Dasar": {
        "kegagalan_per_unit_tahun": FAILURES_PER_UNIT_YEAR,
        "downtime_jam_per_kegagalan": DOWNTIME_HOURS_PER_FAILURE,
        "biaya_downtime_per_jam": 0.5,
        "biaya_perbaikan_darurat": 3,
        "biaya_perbaikan_terencana": 1,
        "biaya_inspeksi": 0.1,
        "interval_penggantian_bulan": 6,
        "biaya_penggantian_preventif": 1.2,
        "kegagalan_lolos_preventif": 0.3,
        "biaya_sistem": 1,
    },
    "Batas tinggi": {
        "kegagalan_per_unit_tahun": FAILURES_PER_UNIT_YEAR,
        "downtime_jam_per_kegagalan": DOWNTIME_HOURS_PER_FAILURE,
        "biaya_downtime_per_jam": 1.5,
        "biaya_perbaikan_darurat": 5,
        "biaya_perbaikan_terencana": 1.5,
        "biaya_inspeksi": 0.2,
        "interval_penggantian_bulan": 3,
        "biaya_penggantian_preventif": 2,
        "kegagalan_lolos_preventif": 0.6,
        "biaya_sistem": 3,
    },
}
PARAM_LABELS = {
    "kegagalan_per_unit_tahun": "Kegagalan besar per unit per tahun",
    "downtime_jam_per_kegagalan": "Downtime per kegagalan (jam)",
    "biaya_downtime_per_jam": "Biaya downtime per jam (UB/jam)",
    "biaya_perbaikan_darurat": "Biaya perbaikan darurat (UB)",
    "biaya_perbaikan_terencana": "Biaya perbaikan terencana prediktif (UB)",
    "biaya_inspeksi": "Biaya inspeksi per alarm palsu (UB)",
    "interval_penggantian_bulan": "Interval penggantian terjadwal (bulan)",
    "biaya_penggantian_preventif": "Biaya penggantian terjadwal (UB/penggantian)",
    "kegagalan_lolos_preventif": "Kegagalan yang lolos di preventif",
    "biaya_sistem": "Biaya sistem prediktif (UB/tahun)",
    "recall_resmi": "Recall kegagalan resmi",
    "alarm_palsu_per_minggu": "Alarm Merah tanpa kegagalan resmi per minggu",
}
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": "#e6e5e0", "grid.linewidth": 0.6, "axes.edgecolor": "#8a8984", "axes.titleweight": "bold", "axes.titlesize": 10})


# ---------------------------------------------------------------------------
# Utilitas
# ---------------------------------------------------------------------------
def num(v, digits=2):
    """Format angka Indonesia: titik pemisah ribuan, koma desimal."""
    if v is None or (isinstance(v, (float, np.floating)) and np.isnan(v)):
        return "-"
    text = f"{v:,.{digits}f}"
    return text.replace(",", "_").replace(".", ",").replace("_", ".")


def ub(v, digits=2):
    sign = "-" if v < 0 else ""
    return f"{sign}{num(abs(v), digits)} UB"


# Konversi ilustratif UB ke rupiah. Rumus dan tabel asumsi tetap dalam UB; persentase ROI tidak bergantung nilai ini.
RUPIAH_PER_UB = 50_000_000


METHOD_NAMES = {
    "RandomForest baseline (0,5)": "Baseline Random Forest",
    "XGBoost baseline (0,5)": "Baseline XGBoost",
    "Model final terkalibrasi (ambang teroptimasi)": "Model final terkalibrasi",
    "Hybrid lama Merah (HGB 0,5)": "Sistem hybrid versi awal, Merah",
    "Hybrid lama Kuning atau Merah": "Sistem hybrid versi awal, Kuning/Merah",
    "Hybrid final Merah": "Sistem hybrid final, Merah",
    "Hybrid final Kuning atau Merah": "Sistem hybrid final, Kuning/Merah",
}


def save(fig, name):
    fig.savefig(CHART_DIR / name, dpi=150, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    return f"grafik/{name}"


# ---------------------------------------------------------------------------
# 1. Ringkasan model
# ---------------------------------------------------------------------------
def model_summary():
    base_a = pd.read_csv(MODEL_DIR / "baseline_anomali.csv")
    base_r = pd.read_csv(MODEL_DIR / "baseline_rul.csv")
    if "mae_pra_failure" not in base_r:
        base_r["mae_pra_failure"] = np.nan
    final_a = pd.read_csv(MODEL_DIR / "final_anomali.csv")
    final_r = pd.read_csv(MODEL_DIR / "final_rul.csv")
    targets = pd.read_csv(MODEL_DIR / "final_target.csv")
    choices = pd.read_csv(MODEL_DIR / "final_pilihan_per_putaran.csv")

    anomaly = pd.concat(
        [
            base_a.assign(metode=base_a["model"] + " baseline (0,5)")[["metode", "kejadian", "resmi", "alarm_palsu", "delay_median_menit", "f1_baris", "pr_auc", "brier"]],
            final_a[final_a["metode"].str.startswith(("Model final", "Hybrid"))][["metode", "kejadian", "resmi", "alarm_palsu", "delay_median_menit", "f1_baris", "pr_auc", "brier"]],
        ],
        ignore_index=True,
    )
    rul_cols = ["mae_semua", "mae_pra_failure", "mae_degradasi", "mae_kritis_24j", "nasa_skor_degradasi", "f1_makro_stage", "recall_critical"]
    rul = pd.concat(
        [
            base_r[base_r["skema"] == "walk"].assign(model=lambda d: d["model"] + " baseline")[["model"] + rul_cols + ["alarm_rul_palsu_total"]],
            final_r.assign(model="XGBoost final terkalibrasi + override Failure")[["model"] + rul_cols + ["alarm_rul_palsu_total"]],
        ],
        ignore_index=True,
    )

    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6))
    show = anomaly[anomaly["metode"].isin(["RandomForest baseline (0,5)", "XGBoost baseline (0,5)", "Model final terkalibrasi (ambang teroptimasi)", "Hybrid lama Merah (HGB 0,5)", "Hybrid final Merah"])]
    names = show["metode"].map(METHOD_NAMES).str.replace(", Merah", "", regex=False)
    hits = show["kejadian"].str.split("/").str[0].astype(int)
    colors = [COLORS["muted"], COLORS["muted"], COLORS["s1"], COLORS["muted"], COLORS["s1"]]
    axes[0].barh(names, hits, color=colors, height=0.55)
    axes[0].set_xlim(0, 16)
    axes[0].set_title("Kejadian terdeteksi (dari 16)")
    for y, v in enumerate(hits):
        axes[0].text(v + 0.2, y, str(v), va="center")
    axes[1].barh(names, show["alarm_palsu"], color=colors, height=0.55)
    axes[1].set_title("Alarm palsu (episode, Apr-Agu)")
    axes[1].set_yticklabels([])
    for y, v in enumerate(show["alarm_palsu"]):
        axes[1].text(v + 0.1, y, str(v), va="center")
    for ax in axes:
        ax.invert_yaxis()
        ax.grid(axis="y", visible=False)
    fig.suptitle("Walk-forward April-Agustus 2020: biru = model final", x=0.01, y=1.04, ha="left", fontsize=10)
    chart = save(fig, "01_baseline_vs_final.png")
    return anomaly, rul, targets, choices, chart


def reliability_chart():
    rel = pd.read_csv(MODEL_DIR / "final_reliabilitas.csv")
    fig, ax = plt.subplots(figsize=(4.6, 4.2))
    ax.plot([0, 1], [0, 1], color=COLORS["muted"], linewidth=1, linestyle="--", label="Kalibrasi sempurna")
    for name, color in (("mentah", COLORS["s2"]), ("terkalibrasi", COLORS["s1"])):
        part = rel[(rel["skor"] == name) & (rel["n"] > 0)]
        ax.plot(part["rata_prediksi"], part["frekuensi_nyata"], marker="o", markersize=5, linewidth=2, color=color, label=f"Skor {name}")
    ax.set_xlabel("Rata-rata skor model")
    ax.set_ylabel("Porsi menit yang benar kejadian")
    ax.set_title("Reliabilitas skor anomali (Mei-Agu)")
    ax.legend(frameon=False, loc="upper left")
    return save(fig, "02_reliabilitas.png")


def rul_chart(pred, online):
    fig, axes = plt.subplots(3, 1, figsize=(10, 7.5), sharey=True)
    for ax, f in zip(axes, FAILURES[FAILURES["id"] > 1].itertuples()):  # F1 jatuh di segmen latih pertama, tanpa prediksi.
        window = pred[(pred.index >= f.start - pd.Timedelta(days=5)) & (pred.index <= f.end + pd.Timedelta(hours=6))]
        true = online.loc[window.index, "RUL_Hours"]
        ax.fill_between(window.index, window["rul_bawah"], window["rul_atas"], color=COLORS["s1"], alpha=0.15, linewidth=0, label="Interval 80%")
        ax.plot(true.index, true, color=COLORS["text"], linewidth=1.2, label="RUL sebenarnya")
        ax.plot(window.index, window["rul_prognostik"], color=COLORS["s2"], linewidth=1.2, label="Prognostik (regresi + isotonic)")
        ax.plot(window.index, window["rul_pred"], color=COLORS["s1"], linewidth=2, label="RUL final (dengan override Failure)")
        ax.set_title(f"F{f.id}: mulai {f.start:%d %b %H:%M}")
        ax.set_ylabel("Jam")
    axes[0].legend(frameon=False, ncol=4, loc="lower left", fontsize=8)
    fig.tight_layout()
    return save(fig, "03_rul_walkforward.png")


# ---------------------------------------------------------------------------
# 2. FP / FN
# ---------------------------------------------------------------------------
def nearest_event(a, b):
    best = None
    for e in EVENTS.itertuples():
        if b < e.start:
            gap = (e.start - b).total_seconds() / 3600
            side = "sebelum"
        elif a > e.end:
            gap = (a - e.end).total_seconds() / 3600
            side = "sesudah"
        else:
            gap, side = 0.0, "di dalam"
        if best is None or gap < best[1]:
            best = (e.id, gap, side)
    return best


def categorize_fp(row):
    if row["jarak_ke_kejadian_jam"] <= 6:
        return "Dekat batas kejadian berlabel (<= 6 jam)"
    if row["pola_kebocoran_tak_berlabel"]:
        return "Pola kebocoran tanpa label"
    if row["duty_60"] >= 0.5:
        return "Beban tinggi tanpa label"
    if row["sesudah_gap_data"]:
        return "Sesudah gap data"
    return "Lainnya"


def fp_table(alarm, rows, train_table, gaps, level):
    result = evaluate(to_episodes(alarm))
    records = []
    for a, b in result["false_alarms"]:
        event_id, gap, side = nearest_event(a, b)
        record = {
            "level": level,
            "mulai": a,
            "menit": int((b - a).total_seconds() / 60) + 1,
            "kejadian_terdekat": event_id,
            "posisi": side,
            "jarak_ke_kejadian_jam": round(gap, 1),
            "pola_kebocoran_tak_berlabel": bool(train_table["suspect"].reindex(pd.date_range(a, b, freq="1min")).fillna(False).any()),
            "sesudah_gap_data": bool((((a - gaps) >= pd.Timedelta(0)) & ((a - gaps) <= pd.Timedelta(hours=2))).any()),
        }
        for column in ("duty_60", "load_run_min", "oil_mean_15", "curr_mean_60", "tp2_mean_60"):
            record[column] = round(float(rows.loc[a, column]), 3) if a in rows.index else np.nan
        record["jam"] = a.hour
        records.append(record)
    table = pd.DataFrame(records)
    if len(table):
        table["kategori"] = table.apply(categorize_fp, axis=1)
    return table


def fn_table(pred, online):
    red = pred["status_final"] == "Merah"
    warning = pred["status_final"].isin(["Kuning", "Merah"])
    red_first = evaluate(to_episodes(red))["first_alarm"]
    warn_first = evaluate(to_episodes(warning))["first_alarm"]
    records = []
    for e in EVENTS.itertuples():
        window = pred[(pred.index >= e.start - MARGIN) & (pred.index <= e.end)]
        grid = online[(online.index >= e.start) & (online.index <= e.end)]
        records.append(
            {
                "kejadian": e.id,
                "resmi": e.official,
                "durasi_menit": int((e.end - e.start).total_seconds() / 60),
                "porsi_data_ok": round(float(grid["data_ok"].mean()), 2),
                "merah": red_first[e.id] is not None,
                "kuning_atau_merah": warn_first[e.id] is not None,
                "delay_merah_menit": (red_first[e.id] - e.start).total_seconds() / 60 if red_first[e.id] is not None else np.nan,
                "skor_maks": round(float(window["p_terkalibrasi"].max()), 3) if len(window) else np.nan,
                "model_aktif": bool(window["model_aktif"].any()) if len(window) else False,
                "duty_60_maks": round(float(online.loc[grid.index, "duty_60"].max()), 2),
                "load_run_maks": float(online.loc[grid.index, "load_run_min"].max()),
            }
        )
    table = pd.DataFrame(records)

    def reason(r):
        if r["merah"]:
            return "-"
        if not r["model_aktif"]:
            if r["durasi_menit"] < 60:
                return "April: model supervised belum ada, dan kejadian < 60 menit sehingga aturan cold start (IF 60 menit) tidak sempat menjadi Merah"
            return "April: model supervised belum ada"
        if r["porsi_data_ok"] < 0.5:
            return "Data sensor sebagian besar kosong"
        return "Skor di bawah ambang"

    table["penyebab_terlewat"] = table.apply(reason, axis=1)
    return table


def fp_chart(fp_red, fp_warn):
    order = ["Dekat batas kejadian berlabel (<= 6 jam)", "Pola kebocoran tanpa label", "Beban tinggi tanpa label", "Sesudah gap data", "Lainnya"]
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.2), sharey=True)
    for ax, table, title, color in ((axes[0], fp_red, "Merah (notifikasi)", COLORS["s1"]), (axes[1], fp_warn, "Kuning atau Merah (dashboard)", COLORS["s2"])):
        counts = table["kategori"].value_counts().reindex(order).fillna(0).astype(int) if len(table) else pd.Series(0, index=order)
        ax.barh(order, counts.to_numpy(), color=color, height=0.55)
        for y, v in enumerate(counts.to_numpy()):
            ax.text(v + 0.2, y, str(v), va="center")
        ax.set_title(f"Alarm palsu {title}: {int(counts.sum())}")
        ax.invert_yaxis()
        ax.grid(axis="y", visible=False)
    fig.tight_layout()
    return save(fig, "04_fp_kategori.png")


def confusion(pred):
    later = pred[pred.index >= MAY]
    y, neutral = row_labels(later.index)
    used = ~neutral
    decision = (later["p_terkalibrasi"] > later["ambang_anomali"]).to_numpy()[used]
    y = y[used]
    return pd.DataFrame(
        {"": ["Sebenarnya kejadian", "Sebenarnya normal"], "Prediksi kejadian": [int((decision & (y == 1)).sum()), int((decision & (y == 0)).sum())], "Prediksi normal": [int((~decision & (y == 1)).sum()), int((~decision & (y == 0)).sum())]}
    )


# ---------------------------------------------------------------------------
# 3-4. ROI dan sensitivitas
# ---------------------------------------------------------------------------
def official_alarm_metrics(alarm, weeks):
    episodes = to_episodes(alarm)
    official = EVENTS[
        EVENTS["official"]
        & (EVENTS["start"] >= alarm.index.min())
        & (EVENTS["start"] <= alarm.index.max())
    ]
    matched_episodes = set()
    detected = 0
    for event in official.itertuples():
        hits = [
            i for i, (start, end) in enumerate(episodes)
            if start <= event.end and end >= event.start - MARGIN
        ]
        if hits:
            detected += 1
            matched_episodes.add(hits[0])
    false_positives = sum(
        i not in matched_episodes
        and not any(start <= gap_end and end >= gap_start for gap_start, gap_end in MAINTENANCE_GAPS)
        for i, (start, end) in enumerate(episodes)
    )
    return {
        "recall_resmi": detected / len(official),
        "alarm_palsu_per_minggu": false_positives / weeks,
    }


def detection_inputs(hybrid_status):
    return official_alarm_metrics(hybrid_status == "Merah", TEST_WEEKS)


def roi(params, detection):
    p = {**params, **detection}
    failures = p["kegagalan_per_unit_tahun"]
    reactive_per_failure = (
        p["downtime_jam_per_kegagalan"] * p["biaya_downtime_per_jam"]
        + p["biaya_perbaikan_darurat"]
    )
    reactive_year = failures * reactive_per_failure

    preventive_replacements = 12 / p["interval_penggantian_bulan"]
    preventive_failures = failures * p["kegagalan_lolos_preventif"]
    preventive_year = (
        preventive_replacements * p["biaya_penggantian_preventif"]
        + preventive_failures * reactive_per_failure
    )

    true_positives = failures * p["recall_resmi"]
    false_negatives = failures - true_positives
    false_positives = p["alarm_palsu_per_minggu"] * 52
    planned_repairs = true_positives * p["biaya_perbaikan_terencana"]
    missed_failure_cost = false_negatives * reactive_per_failure
    inspection_cost = false_positives * p["biaya_inspeksi"]
    predictive_year = planned_repairs + missed_failure_cost + inspection_cost + p["biaya_sistem"]
    saving_vs_reactive = reactive_year - predictive_year
    saving_vs_preventive = preventive_year - predictive_year
    return {
        "biaya_reaktif_per_tahun": reactive_year,
        "biaya_preventif_per_tahun": preventive_year,
        "tp_per_tahun": true_positives,
        "fn_per_tahun": false_negatives,
        "fp_per_tahun": false_positives,
        "biaya_perbaikan_terencana_per_tahun": planned_repairs,
        "biaya_kegagalan_lolos_per_tahun": missed_failure_cost,
        "biaya_inspeksi_per_tahun": inspection_cost,
        "biaya_sistem_per_tahun": p["biaya_sistem"],
        "biaya_prediktif_per_tahun": predictive_year,
        "penghematan_vs_reaktif_per_tahun": saving_vs_reactive,
        "penghematan_vs_preventif_per_tahun": saving_vs_preventive,
        "roi_vs_reaktif_persen": saving_vs_reactive / p["biaya_sistem"] * 100,
        "roi_vs_preventif_persen": saving_vs_preventive / p["biaya_sistem"] * 100,
    }


def roi_tables(detection):
    rows = []
    for name, params in ROI_SCENARIOS.items():
        rows.append({"skenario": name, **roi(params, detection)})
    return pd.DataFrame(rows)


def tornado(detection, swing=0.3):
    base_params = ROI_SCENARIOS["Dasar"]
    base = roi(base_params, detection)["roi_vs_reaktif_persen"]
    rows = []
    keys = (
        "kegagalan_per_unit_tahun",
        "downtime_jam_per_kegagalan",
        "biaya_downtime_per_jam",
        "biaya_perbaikan_darurat",
        "biaya_perbaikan_terencana",
        "biaya_inspeksi",
        "biaya_sistem",
        "recall_resmi",
        "alarm_palsu_per_minggu",
    )
    for key in keys:
        values = []
        for factor in (1 - swing, 1 + swing):
            params, det = dict(base_params), dict(detection)
            if key in params:
                params[key] = params[key] * factor
                if key == "kegagalan_lolos_preventif":
                    params[key] = min(max(params[key], 0.0), 1.0)
            else:
                det[key] = min(det[key] * factor, 1.0) if key.startswith("recall") else det[key] * factor
            values.append(roi(params, det)["roi_vs_reaktif_persen"])
        rows.append({"parameter": PARAM_LABELS[key], "roi_turun_30": values[0], "roi_naik_30": values[1], "rentang": abs(values[1] - values[0])})
    return pd.DataFrame(rows).sort_values("rentang", ascending=False), base


def break_even(detection):
    """Nilai tiap parameter yang membuat ROI vs reaktif = 0, parameter lain tetap pada nilai dasar."""
    params = ROI_SCENARIOS["Dasar"]
    rows = []
    for key in ("recall_resmi", "alarm_palsu_per_minggu", "kegagalan_per_unit_tahun"):
        current = params[key] if key in params else detection[key]

        def f(value):
            p, d = (dict(params), dict(detection))
            (p if key in p else d)[key] = value
            return roi(p, d)["roi_vs_reaktif_persen"]

        lo, hi = 0.0, current * 50
        if key == "recall_resmi":
            hi = 1.0
        if np.sign(f(lo)) == np.sign(f(hi)):
            rows.append({"parameter": PARAM_LABELS[key], "nilai_dasar": current, "titik_impas": np.nan})
            continue
        rising = f(hi) > f(lo)
        for _ in range(80):
            mid = (lo + hi) / 2
            if (f(mid) < 0) == rising:
                lo = mid
            else:
                hi = mid
        rows.append({"parameter": PARAM_LABELS[key], "nilai_dasar": current, "titik_impas": round((lo + hi) / 2, 3), "arah": "minimal" if rising else "maksimal"})
    return pd.DataFrame(rows)


def threshold_curve(pred):
    """Ilustrasi saja: ambang diterapkan pada bulan uji yang sama. Tidak boleh dipakai untuk memilih ambang."""
    later = pred[pred["model_aktif"]]
    rows = []
    for thr in np.round(np.arange(0.1, 0.96, 0.05), 2):
        alarm = persist_alarm(later["p_terkalibrasi"] > thr)
        result = evaluate(to_episodes(alarm))
        later_events = EVENTS[EVENTS["start"] >= MAY]
        hit = {i: result["first_alarm"][i] is not None for i in later_events["id"]}
        official = later_events[later_events["official"]]["id"]
        minor = later_events[~later_events["official"]]["id"]
        rows.append(
            {
                "ambang": thr,
                "kejadian_mei_agu": sum(hit.values()),
                "recall_resmi": sum(hit[i] for i in official) / len(official),
                "recall_kecil": sum(hit[i] for i in minor) / len(minor),
                "alarm_palsu": len(result["false_alarms"]),
                "delay_median_menit": result["median_delay"],
            }
        )
    table = pd.DataFrame(rows)
    weeks_active = (later.index.max() - later.index.min()).total_seconds() / (7 * 86400)
    params = ROI_SCENARIOS["Dasar"]
    nets = []
    for r in table.itertuples():
        alarm = persist_alarm(later["p_terkalibrasi"] > r.ambang)
        det = official_alarm_metrics(alarm, weeks_active)
        nets.append(roi(params, det)["penghematan_vs_reaktif_per_tahun"])
    table["penghematan_vs_reaktif_per_tahun_dasar"] = nets
    return table


def roi_charts(roi_table, tornado_table, base_roi, curve, chosen_thresholds):
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.4))
    names = roi_table["skenario"]
    colors = [COLORS["s2"], COLORS["s1"], COLORS["s3"]]
    x = np.arange(len(names))
    width = 0.24
    for offset, key, label, color in (
        (-width, "biaya_reaktif_per_tahun", "Reaktif", COLORS["s2"]),
        (0, "biaya_preventif_per_tahun", "Preventif", COLORS["s1"]),
        (width, "biaya_prediktif_per_tahun", "Prediktif", COLORS["s3"]),
    ):
        axes[0].bar(x + offset, roi_table[key], width, label=label, color=color)
    axes[0].set_xticks(x, names)
    axes[0].set_ylabel("Biaya (UB/tahun)")
    axes[0].set_title("Biaya tahunan per strategi")
    axes[0].legend(frameon=False)
    axes[1].bar(x - width / 2, roi_table["roi_vs_reaktif_persen"], width, label="vs reaktif", color=COLORS["s2"])
    axes[1].bar(x + width / 2, roi_table["roi_vs_preventif_persen"], width, label="vs preventif", color=COLORS["s1"])
    axes[1].axhline(0, color=COLORS["text"], linewidth=0.8)
    axes[1].set_xticks(x, names)
    axes[1].set_title("ROI tahunan: penghematan / biaya sistem")
    axes[1].set_ylabel("ROI (%)")
    axes[1].legend(frameon=False)
    for ax in axes:
        ax.grid(axis="x", visible=False)
    fig.suptitle("Simulasi biaya dan ROI per unit APU (asumsi UB)", x=0.01, y=1.04, ha="left", fontsize=10)
    roi_chart = save(fig, "05_roi_skenario.png")

    fig, ax = plt.subplots(figsize=(8, 4.2))
    t = tornado_table.iloc[::-1]
    y = np.arange(len(t))
    ax.barh(y, t["roi_turun_30"] - base_roi, left=base_roi, color=COLORS["s2"], height=0.55, label="Parameter -30%")
    ax.barh(y, t["roi_naik_30"] - base_roi, left=base_roi, color=COLORS["s1"], height=0.55, label="Parameter +30%")
    ax.axvline(base_roi, color=COLORS["text"], linewidth=0.8)
    ax.set_yticks(y)
    ax.set_yticklabels(t["parameter"])
    ax.set_xlabel("ROI vs reaktif (%)")
    ax.set_title(f"Sensitivitas ROI pada nilai dasar ({base_roi:,.0f}%)")
    ax.legend(frameon=False, loc="lower right")
    ax.grid(axis="y", visible=False)
    tornado_chart = save(fig, "06_tornado_sensitivitas.png")

    fig, axes = plt.subplots(1, 3, figsize=(11, 3.2), sharex=True)
    axes[0].plot(curve["ambang"], curve["kejadian_mei_agu"], color=COLORS["s1"], marker="o", markersize=4, linewidth=2)
    axes[0].set_title("Kejadian Mei-Agu terdeteksi (dari 12)")
    axes[1].plot(curve["ambang"], curve["alarm_palsu"], color=COLORS["s2"], marker="o", markersize=4, linewidth=2)
    axes[1].set_title("Alarm palsu (episode)")
    axes[2].plot(curve["ambang"], curve["penghematan_vs_reaktif_per_tahun_dasar"], color=COLORS["s3"], marker="o", markersize=4, linewidth=2)
    axes[2].set_title("Penghematan vs reaktif/tahun, dasar (UB)")
    for ax in axes:
        for thr in chosen_thresholds:
            ax.axvline(thr, color=COLORS["muted"], linewidth=0.8, linestyle=":")
        ax.set_xlabel("Ambang skor terkalibrasi")
    fig.suptitle("Sensitivitas ambang (ilustrasi pada data uji; garis titik = ambang yang dipilih validasi dalam)", x=0.01, y=1.04, ha="left", fontsize=10)
    fig.tight_layout()
    threshold_chart = save(fig, "07_sensitivitas_ambang.png")
    return roi_chart, tornado_chart, threshold_chart


# ---------------------------------------------------------------------------
# 5. Pola degradasi
# ---------------------------------------------------------------------------
TRAJECTORY_FEATURES = [("duty_60", "Duty 60 menit"), ("load_run_min", "Lama berbeban terus-menerus (menit)"), ("oil_mean_15", "Suhu oli 15 menit (°C)"), ("curr_mean_60", "Arus motor 60 menit (A)")]


def degradation_tables(online):
    valid = online[online["data_ok"] & ~online["in_grace"]]
    bins = [-0.001, 0.001, 2, 6, 12, 24, 48, 71.99]  # RUL 72 (kondisi sehat) tidak masuk jendela mana pun.
    labels = ["Failure", "0-2 j", "2-6 j", "6-12 j", "12-24 j", "24-48 j", "48-72 j"]
    rows = []
    healthy = valid[(valid["segment"] == 5) & (valid["RUL_Hours"] >= RUL_CAP)]
    for f in FAILURES.itertuples():
        seg = valid[valid["segment"] == f.id]
        cut = pd.cut(seg["RUL_Hours"], bins, labels=labels, include_lowest=True)
        g = seg.groupby(cut, observed=False)[[c for c, _ in TRAJECTORY_FEATURES]].mean()
        for label, values in g.iterrows():
            rows.append({"failure": f"F{f.id}", "jendela": label, **values.round(3).to_dict(), "n_menit": int((cut == label).sum())})
    table = pd.DataFrame(rows)
    reference = {c: round(float(healthy[c].quantile(0.95)), 3) for c, _ in TRAJECTORY_FEATURES}
    return table, reference


def precursor_table():
    rows = []
    for f in FAILURES.itertuples():
        before = EVENTS[(~EVENTS["official"]) & (EVENTS["end"] < f.start) & (EVENTS["start"] >= f.start - pd.Timedelta(days=14))]
        rows.append(
            {
                "failure": f"F{f.id} ({f.start:%d %b})",
                "kejadian_kecil_14_hari_sebelumnya": ", ".join(before["id"]) if len(before) else "-",
                "jarak_terdekat_hari": round((f.start - before["end"].max()).total_seconds() / 86400, 1) if len(before) else np.nan,
            }
        )
    return pd.DataFrame(rows)


def precursor_rate(days=7):
    """Berapa kejadian kecil yang diikuti kegagalan resmi dalam 'days' hari (nilai prediktif positif aturan prekursor)."""
    minor = EVENTS[~EVENTS["official"]]
    followed = []
    for e in minor.itertuples():
        nxt = FAILURES[FAILURES["start"] > e.end]
        followed.append(bool(len(nxt)) and (nxt["start"].iloc[0] - e.end) <= pd.Timedelta(days=days))
    return sum(followed), len(minor)


def trajectory_chart(online, reference):
    fig, axes = plt.subplots(len(TRAJECTORY_FEATURES), 1, figsize=(10, 9), sharex=True)
    palette = [COLORS["s1"], COLORS["s2"], COLORS["s3"], "#6250d6"]
    for ax, (column, title) in zip(axes, TRAJECTORY_FEATURES):
        for color, f in zip(palette, FAILURES.itertuples()):
            window = online[(online.index >= f.start - pd.Timedelta(hours=72)) & (online.index <= f.start + pd.Timedelta(hours=2))]
            hours = (window.index - f.start).total_seconds() / 3600
            series = window[column].where(window["data_ok"]).rolling(30, min_periods=5).mean()
            ax.plot(hours, series, color=color, linewidth=1.3, label=f"F{f.id}")
        ax.axhline(reference[column], color=COLORS["muted"], linestyle="--", linewidth=1, label="P95 kondisi sehat (Agu)")
        ax.axvline(0, color=COLORS["critical"], linewidth=0.8)
        ax.set_title(title, loc="left")
    axes[0].legend(frameon=False, ncol=5, loc="upper left", fontsize=8)
    axes[-1].set_xlabel("Jam relatif terhadap awal kegagalan (0 = label failure mulai)")
    fig.tight_layout()
    return save(fig, "08_lintasan_degradasi.png")


def importance(bundle):
    rows = []
    for name, (model, _) in zip(bundle["anomaly_member_names"], bundle["anomaly_members"]):
        values = model.feature_importances_
        rows.append(pd.Series(values / values.sum(), index=bundle.get("anomaly_features", FEATURES), name=f"anomali_{name}"))
    rul = bundle["rul_model"].feature_importances_
    rows.append(pd.Series(rul / rul.sum(), index=bundle.get("rul_features", FEATURES), name="rul_xgb"))
    table = pd.concat(rows, axis=1)
    table["anomali"] = table[[c for c in table.columns if c.startswith("anomali_")]].mean(axis=1)
    return table[["anomali", "rul_xgb"]]


def importance_chart(table):
    fig, axes = plt.subplots(1, 2, figsize=(10, 4))
    for ax, column, title, color in ((axes[0], "anomali", "Model anomali final", COLORS["s1"]), (axes[1], "rul_xgb", "Model RUL final", COLORS["s2"])):
        top = table[column].dropna().sort_values(ascending=False).head(10).iloc[::-1]
        ax.barh(top.index, top.to_numpy(), color=color, height=0.6)
        ax.set_title(f"{title}: 10 fitur terpenting")
        ax.set_xlabel("Porsi kepentingan")
        ax.grid(axis="y", visible=False)
    fig.tight_layout()
    return save(fig, "09_fitur_penting.png")


# ---------------------------------------------------------------------------
# Laporan
# ---------------------------------------------------------------------------
def main():
    ensure_dirs()
    train_table, online = load_tables()
    pred = pd.read_parquet(MODEL_DIR / "prediksi_walkforward.parquet")
    bundle = joblib.load(FINAL_DIR / "model_final.joblib")

    anomaly, rul, targets, choices, chart_models = model_summary()
    chart_rel = reliability_chart()
    chart_rul = rul_chart(pred[pred["rul_pred"].notna()], online)

    rows = online.loc[pred.index]
    step = online.index.to_series()[online["data_ok"]].diff()
    gaps = step[step > pd.Timedelta(minutes=30)].index
    fp_red = fp_table(pred["status_final"] == "Merah", rows, train_table, gaps, "Merah")
    fp_warn = fp_table(pred["status_final"].isin(["Kuning", "Merah"]), rows, train_table, gaps, "Kuning atau Merah")
    fn = fn_table(pred, online)
    chart_fp = fp_chart(fp_red, fp_warn)
    conf = confusion(pred)

    detection = detection_inputs(pred["status_final"])  # Sistem hybrid final (model terkalibrasi), walk-forward.
    roi_table = roi_tables(detection)
    tornado_table, base_roi = tornado(detection)
    breakeven = break_even(detection)
    curve = threshold_curve(pred)
    chosen = sorted(pred.loc[pred["model_aktif"], "ambang_anomali"].unique())
    chart_roi, chart_tornado, chart_thr = roi_charts(roi_table, tornado_table, base_roi, curve, chosen)

    degr, reference = degradation_tables(online)
    precursors = precursor_table()
    precursor_followed = precursor_rate()
    chart_traj = trajectory_chart(online, reference)
    imp = importance(bundle)
    chart_imp = importance_chart(imp)

    pd.concat([fp_red, fp_warn]).to_csv(MODEL_DIR / "analisis_fp.csv", index=False)
    fn.to_csv(MODEL_DIR / "analisis_fn.csv", index=False)
    roi_table.to_csv(MODEL_DIR / "analisis_roi.csv", index=False)
    tornado_table.to_csv(MODEL_DIR / "analisis_sensitivitas.csv", index=False)
    curve.to_csv(MODEL_DIR / "analisis_ambang.csv", index=False)
    degr.to_csv(MODEL_DIR / "analisis_degradasi.csv", index=False)
    imp.to_csv(MODEL_DIR / "analisis_fitur_penting.csv")

    conf.to_csv(MODEL_DIR / "analisis_confusion.csv", index=False)
    breakeven.to_csv(MODEL_DIR / "analisis_titik_impas.csv", index=False)
    precursors.to_csv(MODEL_DIR / "analisis_prekursor.csv", index=False)

    true_rul = online.loc[pred.index, "RUL_Hours"]
    pre_failure = (true_rul > 0) & (true_rul < RUL_CAP)
    followed, minor = precursor_followed
    print(f"MAE RUL tebakan tetap {RUL_CAP:.0f} jam (pra-failure): {(RUL_CAP - true_rul[pre_failure]).mean():.1f} jam")
    print(f"Kejadian kecil yang diikuti kegagalan resmi dalam 7 hari: {followed}/{minor}")
    print(f"Tabel: {MODEL_DIR / 'analisis_*.csv'}")
    print(f"Grafik: {CHART_DIR}")


if __name__ == "__main__":
    main()
