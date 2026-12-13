import pandas as pd
from app.schemas.models import ROIRequest
from app.services.alarm_service import build_notifications
from app.services.data_store import DataBundle
from app.core.roi_defaults import SCENARIOS
from app.services.roi_service import calculate, calculate_roi


def test_roi_comparison_is_finite_and_ordered():
    result = calculate( {
        "kegagalan_per_unit_tahun": 6.8,
        "downtime_jam_per_kegagalan": 22.0,
        "biaya_downtime_per_jam": 0.5,
        "biaya_perbaikan_darurat": 3.0,
        "biaya_perbaikan_terencana": 1.0,
        "biaya_inspeksi": 0.1,
        "interval_penggantian_bulan": 6.0,
        "biaya_penggantian_preventif": 1.2,
        "kegagalan_lolos_preventif": 0.3,
        "biaya_sistem": 1.0,
    })
    assert result["reactive"] > 0
    assert result["preventive"] > 0
    assert result["predictive"] > 0
    assert result["roi_reactive"] == (result["reactive"] - result["predictive"]) * 100


def test_roi_request_returns_three_scenarios_and_sensitivity():
    result = calculate_roi(ROIRequest(scenario="Dasar"))
    assert result.selected.name == "Dasar"
    assert {scenario.name for scenario in result.scenarios} == {"Batas rendah", "Dasar", "Batas tinggi"}
    assert result.detection_basis["official_recall"] == 1.0
    assert result.sensitivity
    assert result.break_even
    downtime_sensitivity = next(item for item in result.sensitivity if item.parameter == "biaya_downtime_per_jam")
    assert downtime_sensitivity.low_assumption == SCENARIOS["Batas rendah"]["biaya_downtime_per_jam"]
    assert downtime_sensitivity.high_assumption == SCENARIOS["Batas tinggi"]["biaya_downtime_per_jam"]
    low_costs = dict(result.selected.costs)
    low_costs["biaya_downtime_per_jam"] = downtime_sensitivity.low_assumption
    assert downtime_sensitivity.low_savings_vs_reactive == calculate(low_costs)["savings_reactive"]
    assert downtime_sensitivity.low_savings_vs_preventive == calculate(low_costs)["savings_preventive"]
    high_costs = dict(result.selected.costs)
    high_costs["biaya_downtime_per_jam"] = downtime_sensitivity.high_assumption
    assert downtime_sensitivity.high_savings_vs_reactive == calculate(high_costs)["savings_reactive"]
    assert downtime_sensitivity.high_savings_vs_preventive == calculate(high_costs)["savings_preventive"]
    system_cost_break_even = next(item for item in result.break_even if item["parameter"] == "biaya_sistem")
    assert system_cost_break_even["titik_impas"] > result.selected.costs["biaya_sistem"]


def test_roi_api_exposes_low_high_savings_for_both_comparisons():
    from fastapi.testclient import TestClient

    from app.main import app

    response = TestClient(app).post("/api/roi/calculate", json={"scenario": "Dasar"})
    assert response.status_code == 200
    item = next(row for row in response.json()["sensitivity"] if row["parameter"] == "biaya_downtime_per_jam")
    assert item["low_savings_vs_reactive"] is not None
    assert item["high_savings_vs_reactive"] is not None
    assert item["low_savings_vs_preventive"] is not None
    assert item["high_savings_vs_preventive"] is not None
    assert "roi_minus_30" not in item


def test_notification_sent_only_when_status_steps_up():
    import pandas as pd

    frame = pd.DataFrame(
        {
            "status_final": ["Hijau", "Kuning", "Kuning", "Merah", "Hijau", "Merah"],
            "pemicu_final": ["-", "IF", "IF", "XGB", "-", "IF"],
            "TP3": [8.0] * 6,
            "Oil_temperature": [70.0] * 6,
            "Motor_current": [3.0] * 6,
        },
        index=pd.date_range("2020-04-01", periods=6, freq="min", name="timestamp"),
    )
    messages = build_notifications(DataBundle(frame=frame, metadata={}), frame.index[-1])
    # Hanya kenaikan ke Merah yang dikirim; Kuning cukup tampil di dashboard.
    assert [(m.timestamp.minute, m.status) for m in messages if m.channel == "Email"] == [(3, "Merah"), (5, "Merah")]
    assert all(m.delivery == "Simulasi" for m in messages if m.channel == "WhatsApp Bot")
    assert all(m.delivery in {"Belum dikonfigurasi", "Belum dikirim", "Terkirim", "Gagal"} for m in messages if m.channel == "Email")


def test_red_episode_category_uses_historical_labels():
    import pandas as pd

    from app.services.alarm_service import classify_red_episode

    index = pd.date_range("2020-04-01", periods=600, freq="min", name="timestamp")
    frame = pd.DataFrame({"event_id": None, "official": False}, index=index)
    frame.loc[index[100]:index[150], "event_id"] = "E02_F1"
    frame.loc[index[100]:index[150], "official"] = True
    frame.loc[index[400]:index[420], "event_id"] = "E03"
    # Merah 30 menit sebelum kegagalan mulai: masih dalam margin 2 jam.
    assert classify_red_episode(frame, index[70], index[80]) == ("Kegagalan resmi", ["E02_F1"])
    assert classify_red_episode(frame, index[405], index[410]) == ("Kejadian kecil", ["E03"])
    assert classify_red_episode(frame, index[200], index[210]) == ("Alarm palsu", [])


def test_break_even_explains_when_roi_never_turns_negative():
    from app.services.roi_service import break_even_points

    rows = {row["parameter"]: row for row in break_even_points(dict(SCENARIOS["Dasar"]))}
    # Biaya downtime saja sudah membuat reaktif lebih mahal, jadi biaya darurat berapa pun tidak membuat ROI negatif.
    assert rows["biaya_perbaikan_darurat"]["titik_impas"] is None
    assert rows["biaya_perbaikan_darurat"]["keterangan"] == "selalu_positif"
    assert rows["biaya_inspeksi"]["keterangan"] == "impas"
    zero_system = calculate({**SCENARIOS["Dasar"], "biaya_sistem": 0.0})
    assert zero_system["roi_reactive"] is None


def test_api_smoke_against_project_parquet_artifacts():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["data_ready"] is True

    metadata = client.get("/api/replay/metadata")
    assert metadata.status_code == 200
    start = metadata.json()["start"]
    frame = client.get("/api/replay/frame", params={"timestamp": start})
    assert frame.status_code == 200
    assert frame.json()["status"] in {"Hijau", "Kuning", "Merah", "Abu-abu"}
    assert "TP3" in frame.json()["sensors"]

    telemetry = client.get("/api/telemetry", params={"start": start, "end": start, "signals": ["TP2", "TP3"]})
    assert telemetry.status_code == 200
    assert len(telemetry.json()["points"]) == 1
    ranges = client.get("/api/telemetry/normal-ranges")
    assert ranges.status_code == 200
    assert {item["signal"] for item in ranges.json()["ranges"]} == {"TP2", "TP3", "Oil_temperature", "Motor_current"}
    assert "status_since" in frame.json()
    assert "threshold" in telemetry.json()["points"][0]
    invalid_signal = client.get("/api/telemetry", params={"start": start, "end": start, "signals": ["NOT_A_SENSOR"]})
    assert invalid_signal.status_code == 422

    through = metadata.json()["end"]
    alarms = client.get("/api/alarms", params={"through": through, "limit": 5})
    notifications = client.get("/api/notifications", params={"through": through, "limit": 4})
    assert alarms.status_code == 200
    assert notifications.status_code == 200
    assert notifications.json()
    assert all(item["status"] == "Merah" for item in notifications.json())
    assert all(item["delivery"] == "Simulasi" for item in notifications.json() if item["channel"] == "WhatsApp Bot")
    red_alarms = [item for item in alarms.json() if item["highest_status"] == "Merah"]
    assert all(item["category"] in {"Kegagalan resmi", "Kejadian kecil", "Alarm palsu"} for item in red_alarms)

    roi = client.post("/api/roi/calculate", json={"scenario": "Dasar", "costs": {"biaya_sistem": 1.25}})
    assert roi.status_code == 200
    assert roi.json()["selected"]["costs"]["biaya_sistem"] == 1.25
    invalid_roi = client.post("/api/roi/calculate", json={"scenario": "Dasar", "costs": {"biaya_sistem": -1}})
    assert invalid_roi.status_code == 422


def test_status_since_marks_start_of_current_status_run():
    from app.services.data_store import load_data
    from app.services.replay_service import get_frame

    bundle = load_data()
    statuses = bundle.frame["status_final"]
    changes = statuses.ne(statuses.shift())
    change_at = changes[changes].index[50]
    later = change_at + pd.Timedelta(minutes=1)
    if statuses.loc[later] == statuses.loc[change_at]:
        assert get_frame(bundle, later).status_since == change_at.to_pydatetime()
    assert get_frame(bundle, change_at).status_since == change_at.to_pydatetime()


def test_normal_ranges_split_motor_current_by_load():
    from app.services.data_store import load_data
    from app.services.normal_ranges import compute_normal_ranges, range_for

    ranges = compute_normal_ranges(load_data())
    loaded = range_for(ranges, "Motor_current", "berbeban")
    idle = range_for(ranges, "Motor_current", "tanpa_beban")
    assert loaded and idle
    assert loaded["low"] > idle["high"]
    tp3 = range_for(ranges, "TP3", None)
    assert tp3 and tp3["low"] < tp3["high"]


def test_metadata_reports_when_rul_starts_and_which_stages_appear():
    from app.services.data_store import load_data
    from app.services.replay_service import replay_metadata

    summary = replay_metadata(load_data()).model_summary
    assert summary.rul_first_at is not None
    assert set(summary.rul_stages_seen) <= {"Failure", "Critical", "Warning", "Normal"}
    assert "Normal" in summary.rul_stages_seen
