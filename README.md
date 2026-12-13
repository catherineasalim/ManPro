# Pemeliharaan Prediktif Kompresor MetroPT-3

Proyek ManPro Kelompok 20. Isinya pipeline model (deteksi anomali, perkiraan RUL, analisis biaya) untuk kompresor udara (APU) kereta Metro do Porto, dan dashboard yang memutar ulang hasilnya per menit.

```
kel20/
├── anomaly_detection/   preprocessing, model hybrid, model final + RUL, laporan analisis, tes
│   └── output/          hasil yang sudah jadi (parquet, model, grafik), dipakai dashboard
└── dashboard/
    ├── backend/         FastAPI, membaca output/ dan menyajikan API
    └── frontend/        React + Vite
```

## Prasyarat

- Python 3.12 atau lebih baru
- Node.js 20 atau lebih baru

Buat satu virtual environment di root repo, lalu pasang paket model dan backend:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install numpy pandas scikit-learn joblib matplotlib pyarrow xgboost
pip install -r dashboard/backend/requirements.txt
```

## Menjalankan dashboard

Hasil model sudah ada di `anomaly_detection/output/`, jadi dashboard bisa langsung dijalankan tanpa melatih ulang. Buka dua terminal dari root repo.

**Terminal 1, backend** (http://127.0.0.1:8000, dokumentasi API di `/docs`):

```powershell
cd dashboard/backend
Copy-Item .env.example .env
..\..\.venv\Scripts\python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2, frontend** (http://127.0.0.1:5173):

```powershell
cd dashboard/frontend
Copy-Item .env.example .env
npm.cmd install
npm.cmd run dev
```

### Email notifikasi

Email dikirim lewat Mailtrap setiap replay melewati status Kritis. Isi `dashboard/backend/.env`:

```
MAILTRAP_API_KEY=api_key_mailtrap
MAILTRAP_RECIPIENT_EMAIL=email_penerima
```

Restart backend sesudah mengubah `.env`. Tanpa API key, replay tetap jalan dan status email tampil "Belum dikonfigurasi". WhatsApp masih simulasi. File `.env` tidak ikut ter-commit.

## Melatih ulang model (opsional)

Jalankan dari root repo:

```powershell
python -m anomaly_detection.run_all
```

Urutannya: tes, model hybrid, grafik hybrid, model baseline, model final terkalibrasi, laporan analisis, uji model final. Totalnya sekitar 15 menit.

Membuat ulang preprocessing butuh dataset mentah (sekitar 218 MB, tidak ada di repo). Unduh dari [UCI MetroPT-3](https://archive.ics.uci.edu/dataset/791/metropt+3+dataset), taruh `MetroPT3(AirCompressor).csv` di root repo tanpa mengganti nama, lalu jalankan `python -m anomaly_detection.run_all --dengan-preprocessing`. Jangan buka lalu simpan CSV itu di Excel, karena barisnya terpotong dan kegagalan F4 hilang. File yang utuh berisi 1.516.948 baris.

## Tes

```powershell
python -m anomaly_detection.tests.test_hybrid
python -m anomaly_detection.tests.test_model
python -m anomaly_detection.tests.test_roi
cd dashboard/backend; ..\..\.venv\Scripts\python -m pytest
cd ../frontend; npm.cmd test; npm.cmd run build
```

## File yang dibaca dashboard

| File | Isi |
|---|---|
| `anomaly_detection/output/dataprep/dataset_online_1min.parquet` | Nilai sensor per menit |
| `anomaly_detection/output/model/prediksi_walkforward.parquet` | Skor, ambang, status, pemicu, dan RUL per menit, April sampai Agustus 2020 |
| `anomaly_detection/output/model/final/metadata.json` | Jenis model, fitur, dan metrik validasi |
| `dashboard/backend/app/core/roi_defaults.py` | Asumsi biaya untuk halaman Biaya & ROI |

## Hal yang perlu diingat

- **Replay memakai prediksi walk-forward, bukan model final.** Model final (`output/model/final/model_final.joblib`) sudah dilatih dengan data Februari sampai Agustus 2020, jadi kalau dipakai untuk memutar ulang periode itu hasilnya terlihat terlalu bagus. Model final hanya untuk data baru, lewat `python -m anomaly_detection.rul_final.predict`.
- **Status di dashboard:** Aman (Hijau), Perhatian (Kuning), Kritis (Merah), Data kosong (Abu-abu). Notifikasi hanya dikirim untuk Kritis.
- **RUL hanya perkiraan kasar.** Validasi belum membuktikan model bisa memberi peringatan 24 sampai 72 jam sebelum kegagalan.
- **Angka rupiah adalah ilustrasi** dengan asumsi 1 UB = Rp 50 juta, bukan biaya operasional nyata.

## Masalah umum

| Gejala | Solusi |
|---|---|
| `ModuleNotFoundError: anomaly_detection` | Jalankan dari root repo dengan `python -m ...`, bukan `python file.py` |
| Error engine parquet | `pip install pyarrow` |
| Frontend menampilkan server tidak terhubung | Pastikan backend jalan di port 8000 dan `VITE_API_URL` di `dashboard/frontend/.env` benar |
| `npm` ditolak PowerShell | Pakai `npm.cmd` |
| `FileNotFoundError: MetroPT3(AirCompressor).csv` | CSV belum ada di root repo, atau namanya berbeda |

## Referensi

Davari, N., Veloso, B., Ribeiro, R. P., Pereira, P. M., & Gama, J. (2021). Predictive maintenance based on anomaly detection using deep learning for air production unit in the railway industry. IEEE DSAA 2021. Daftar 16 kejadian evaluasi berasal dari Tabel II paper ini.
