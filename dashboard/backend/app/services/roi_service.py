from __future__ import annotations

from copy import deepcopy

from app.core.roi_defaults import DETECTION_DEFAULTS, RUPIAH_PER_UB, SCENARIOS
from app.schemas.models import ROIRequest, ROIResponse, ROIScenario, ROISensitivity


def calculate(costs: dict[str, float]) -> dict[str, float]:
    p = {**costs, **DETECTION_DEFAULTS}
    failures = p["kegagalan_per_unit_tahun"]
    reactive_per_failure = p["downtime_jam_per_kegagalan"] * p["biaya_downtime_per_jam"] + p["biaya_perbaikan_darurat"]
    reactive = failures * reactive_per_failure
    preventive_failures = failures * p["kegagalan_lolos_preventif"]
    preventive = 12 / p["interval_penggantian_bulan"] * p["biaya_penggantian_preventif"] + preventive_failures * reactive_per_failure
    true_positives = failures * p["official_recall"]
    false_negatives = failures - true_positives
    false_positives = p["false_red_alarms_per_week"] * 52
    predictive = (
        true_positives * p["biaya_perbaikan_terencana"]
        + false_negatives * reactive_per_failure
        + false_positives * p["biaya_inspeksi"]
        + p["biaya_sistem"]
    )
    return {
        "reactive": reactive,
        "preventive": preventive,
        "predictive": predictive,
        "savings_reactive": reactive - predictive,
        "savings_preventive": preventive - predictive,
        "roi_reactive": (reactive - predictive) / p["biaya_sistem"] * 100 if p["biaya_sistem"] else None,
        "roi_preventive": (preventive - predictive) / p["biaya_sistem"] * 100 if p["biaya_sistem"] else None,
    }


def _scenario(name: str, costs: dict[str, float]) -> ROIScenario:
    result = calculate(costs)
    return ROIScenario(
        name=name,
        costs=costs,
        annual_costs={"Reaktif": result["reactive"], "Preventif": result["preventive"], "Prediktif": result["predictive"]},
        savings_vs_reactive=result["savings_reactive"],
        savings_vs_preventive=result["savings_preventive"],
        roi_vs_reactive_percent=result["roi_reactive"],
        roi_vs_preventive_percent=result["roi_preventive"],
    )


def calculate_roi(request: ROIRequest) -> ROIResponse:
    scenarios = deepcopy(SCENARIOS)
    selected_costs = scenarios[request.scenario]
    if request.costs:
        unknown = set(request.costs) - set(selected_costs)
        if unknown:
            raise ValueError(f"Parameter biaya tidak dikenal: {', '.join(sorted(unknown))}")
        for key, value in request.costs.items():
            if value < 0:
                raise ValueError(f"Nilai {key} tidak boleh negatif.")
            if key == "interval_penggantian_bulan" and value <= 0:
                raise ValueError("Interval penggantian harus lebih dari nol.")
            if key == "kegagalan_lolos_preventif" and value > 1:
                raise ValueError("Kegagalan lolos preventif harus di antara 0 dan 1.")
            scenarios[request.scenario][key] = value
    selected = _scenario(request.scenario, scenarios[request.scenario])
    all_scenarios = [_scenario(name, costs) for name, costs in scenarios.items()]

    sensitivity: list[ROISensitivity] = []
    for key in scenarios[request.scenario]:
        low_value = scenarios["Batas rendah"][key]
        high_value = scenarios["Batas tinggi"][key]
        if low_value == high_value:
            continue
        low_costs, high_costs = dict(scenarios[request.scenario]), dict(scenarios[request.scenario])
        low_costs[key], high_costs[key] = low_value, high_value
        low_result, high_result = calculate(low_costs), calculate(high_costs)
        sensitivity.append(ROISensitivity(
            parameter=key,
            low_assumption=low_value,
            high_assumption=high_value,
            low_savings_vs_reactive=low_result["savings_reactive"],
            high_savings_vs_reactive=high_result["savings_reactive"],
            low_savings_vs_preventive=low_result["savings_preventive"],
            high_savings_vs_preventive=high_result["savings_preventive"],
        ))

    return ROIResponse(
        detection_basis=DETECTION_DEFAULTS,
        rupiah_per_ub=RUPIAH_PER_UB,
        selected=selected,
        scenarios=all_scenarios,
        sensitivity=sensitivity,
        break_even=break_even_points(dict(scenarios[request.scenario])),
    )


def break_even_points(base: dict[str, float]) -> list[dict]:
    """Nilai tiap parameter yang membuat prediktif sama mahal dengan reaktif (ROI vs reaktif = 0).

    `keterangan`: "impas" jika titik ditemukan, "selalu_positif" / "selalu_negatif" jika ROI tidak berganti tanda
    pada rentang 0 sampai 50x nilai sekarang. Tanda dicek dari penghematan, sehingga tetap jalan saat biaya sistem 0.
    """
    rows = []
    for key in ("biaya_perbaikan_darurat", "biaya_inspeksi", "biaya_sistem", "kegagalan_per_unit_tahun"):
        original = base[key]

        def saving_at(value: float) -> float:
            candidate = dict(base)
            candidate[key] = value
            return calculate(candidate)["savings_reactive"]

        if key == "biaya_sistem":
            # Biaya sistem masuk linear ke biaya prediktif: impas = penghematan sekarang + biaya sistem sekarang.
            threshold = saving_at(original) + original
            found = threshold > 0
            rows.append({"parameter": key, "nilai_sekarang": original, "titik_impas": round(threshold, 3) if found else None,
                         "keterangan": "impas" if found else "selalu_negatif"})
            continue
        lo, hi = 0.0, max(original * 50, 1.0)
        a, b = saving_at(lo), saving_at(hi)
        if a == 0:
            rows.append({"parameter": key, "nilai_sekarang": original, "titik_impas": 0.0, "keterangan": "impas"})
            continue
        if a * b > 0:
            rows.append({"parameter": key, "nilai_sekarang": original, "titik_impas": None,
                         "keterangan": "selalu_positif" if a > 0 else "selalu_negatif"})
            continue
        rising = b > a
        for _ in range(60):
            mid = (lo + hi) / 2
            if (saving_at(mid) < 0) == rising:
                lo = mid
            else:
                hi = mid
        rows.append({"parameter": key, "nilai_sekarang": original, "titik_impas": round((lo + hi) / 2, 3), "keterangan": "impas"})
    return rows
