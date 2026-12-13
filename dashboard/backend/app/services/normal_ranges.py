"""Rentang normal sensor, dari menit berstatus Hijau (Aman) selama replay.

TP2 dan arus motor punya dua kelompok nilai: saat kompresor berbeban (katup intake COMP = 0 sepanjang menit,
arus sekitar 6 A) dan saat tanpa beban (COMP = 1 sepanjang menit). Menit yang COMP-nya pecahan adalah peralihan
di dalam menit itu; nilainya campuran, jadi tidak diberi rentang normal.
"""
from __future__ import annotations

import pandas as pd

from app.services.data_store import DataBundle

LOW_Q, HIGH_Q = 0.05, 0.95
SPLIT_SIGNALS = ("TP2", "Motor_current")
SINGLE_SIGNALS = ("TP3", "Oil_temperature")
UNITS = {"TP2": "bar", "TP3": "bar", "Oil_temperature": "°C", "Motor_current": "A"}
MODE_SIGNAL = "COMP"
PURE = 0.05  # COMP rata-rata per menit; <= 0,05 dianggap 0 penuh, >= 0,95 dianggap 1 penuh

_cache: dict[int, list[dict]] = {}


def loaded_mode(row: pd.Series | dict) -> str | None:
    """'berbeban' jika katup intake terbuka sepanjang menit, 'tanpa_beban' jika tertutup, 'peralihan' jika campuran."""
    value = row.get(MODE_SIGNAL) if hasattr(row, "get") else None
    if value is None or pd.isna(value):
        return None
    value = float(value)
    if value <= PURE:
        return "berbeban"
    if value >= 1 - PURE:
        return "tanpa_beban"
    return "peralihan"


def compute_normal_ranges(bundle: DataBundle) -> list[dict]:
    key = id(bundle.frame)
    if key in _cache:
        return _cache[key]
    frame = bundle.frame
    normal = frame.loc[frame["status_final"].eq("Hijau") & frame["p_terkalibrasi"].notna()]
    ranges: list[dict] = []

    def add(signal: str, mode: str, values: pd.Series) -> None:
        values = pd.to_numeric(values, errors="coerce").dropna()
        if values.empty:
            return
        ranges.append({
            "signal": signal,
            "mode": mode,
            "low": round(float(values.quantile(LOW_Q)), 2),
            "high": round(float(values.quantile(HIGH_Q)), 2),
            "unit": UNITS[signal],
            "samples": int(len(values)),
        })

    for signal in SINGLE_SIGNALS:
        if signal in normal:
            add(signal, "semua", normal[signal])
    if MODE_SIGNAL in normal:
        comp = pd.to_numeric(normal[MODE_SIGNAL], errors="coerce")
        for signal in SPLIT_SIGNALS:
            if signal in normal:
                add(signal, "berbeban", normal.loc[comp <= PURE, signal])
                add(signal, "tanpa_beban", normal.loc[comp >= 1 - PURE, signal])
    _cache[key] = ranges
    return ranges


def range_for(ranges: list[dict], signal: str, mode: str | None) -> dict | None:
    wanted = "semua" if signal in SINGLE_SIGNALS else mode
    return next((item for item in ranges if item["signal"] == signal and item["mode"] == wanted), None)


def top_deviations(bundle: DataBundle, stamp: pd.Timestamp, limit: int = 3) -> list[dict]:
    """Sensor yang paling jauh di luar rentang normal pada satu menit, diukur dalam lebar rentang."""
    if stamp not in bundle.frame.index:
        return []
    row = bundle.frame.loc[stamp]
    ranges = compute_normal_ranges(bundle)
    mode = loaded_mode(row)
    found = []
    for signal in (*SINGLE_SIGNALS, *SPLIT_SIGNALS):
        item = range_for(ranges, signal, mode)
        value = row.get(signal)
        if item is None or value is None or pd.isna(value):
            continue
        value = float(value)
        width = max(item["high"] - item["low"], 1e-6)
        if value > item["high"]:
            distance = (value - item["high"]) / width
        elif value < item["low"]:
            distance = (item["low"] - value) / width
        else:
            continue
        found.append({
            "signal": signal,
            "value": round(value, 2),
            "low": item["low"],
            "high": item["high"],
            "unit": item["unit"],
            "direction": "atas" if value > item["high"] else "bawah",
            "score": round(distance, 3),
        })
    return sorted(found, key=lambda entry: entry["score"], reverse=True)[:limit]
