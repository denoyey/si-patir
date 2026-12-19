# PRD 05: REST API & Webhook Technical Contracts
> **Module Code:** `SI-PATIR-PRD-05`  
> **Parent Document:** [`00-INDEX-AND-OVERVIEW.md`](file:///home/whoami/Documents/Projects/si-patir/docs/prd/00-INDEX-AND-OVERVIEW.md)  
> **Status:** `APPROVED` | **Subsystem:** Interface Contracts

---

## 1. General Specifications
* **Base URL:** `http://localhost:5000/api/v1` (alias `/api`)
* **Transport:** HTTP/1.1 (JSON Over REST) & WebSocket (Socket.io)
* **Default Content-Type:** `application/json; charset=utf-8`
* **Autentikasi:** `Authorization: Bearer <hs256_token>` pada seluruh endpoint mutasi (`POST`, `PUT`, `PATCH`, `DELETE`), kecuali `/webhooks/github` (HMAC SHA-256) dan `/auth/login`.
* **Isolasi Multi-Project:** Seluruh endpoint data (`tasks`, `members`, `logs`, `simulate`) mendukung parameter `?projectId=<id>` (atau `body.projectId`) dengan fallback otomatis ke proyek aktif; webhook GitHub melakukan routing otomatis berdasarkan `repository.full_name` dan memverifikasi HMAC menggunakan secret proyek terkait.
* **Rate Limits:** 120 req/menit (Global), 30 req/menit (Webhook), 10 req/menit (Auth Login)

---

## 1.5 Autentikasi & Sesi (`AuthController`)

### `POST /api/v1/auth/login`
* **Deskripsi:** Memverifikasi username & password (`scryptSync` + `timingSafeEqual`) dan menerbitkan token sesi HS256 (masa berlaku 8 jam).
* **Request Body:**
  ```json
  { "username": "denoyey", "password": "••••••••" }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "token": "<hs256_bearer_token>",
    "user": { "username": "denoyey", "name": "Deni", "role": "lead" },
    "expiresIn": 28800
  }
  ```

### `GET /api/v1/auth/me`
* **Headers Wajib:** `Authorization: Bearer <token>`
* **Success Response (200 OK):** `{ "success": true, "user": { "username": "denoyey", "name": "Deni", "role": "lead" } }`

### `POST /api/v1/auth/logout`
* **Success Response (200 OK):** `{ "success": true, "message": "Logout berhasil." }`

---

## 2. REST Endpoints Specification

### 2.1 Inbound GitHub Webhook
Menangkap event push dari GitHub atau Local Git Hook.

* **Method:** `POST`
* **Path:** `/webhooks/github`
* **Headers:**
  * `Content-Type: application/json`
  * `X-Hub-Signature-256: sha256=<hmac_hex_digest>` *(Opsional pada mode dev)*
* **Request Body Schema:**
  ```json
  {
    "commits": [
      {
        "id": "7a8b9c1d",
        "message": "Selesai modul login auth [done #TASK-02]",
        "author": {
          "name": "Budi Santoso",
          "username": "budi99"
        },
        "url": "https://github.com/kelompok-devops/si-patir-core/commit/7a8b9c1d"
      }
    ]
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Webhook processed securely",
    "processedCount": 1
  }
  ```
* **Error Response (401 Unauthorized):**
  ```json
  {
    "success": false,
    "error": "Unauthorized: Invalid signature"
  }
  ```

---

### 2.2 Instant Commit Simulator
Memicu automasi tugas secara instan tanpa perlu git push fisik (sangat berguna untuk demo cepat).

* **Method:** `POST`
* **Path:** `/simulate-commit`
* **Request Body:**
  ```json
  {
    "developer": "budi99",
    "message": "Fix bug tombol login [done #TASK-02]"
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "taskCode": "TASK-02",
    "message": "Simulated commit executed safely"
  }
  ```

---

### 2.3 Daftar Tugas Proyek
Mengambil semua daftar tugas dari database lokal (MySQL/In-Memory).

* **Method:** `GET`
* **Path:** `/tasks` (atau `/api/v1/tasks`)
* **Success Response (200 OK):**
  ```json
  [
    {
      "id": 1,
      "task_code": "TASK-01",
      "title": "Buat Database & Skema User",
      "status": "Done",
      "assignee": "denoyey",
      "updated_at": "2026-11-06T07:29:02.000Z"
    },
    {
      "id": 2,
      "task_code": "TASK-02",
      "title": "Integrasi Database & State Engine",
      "status": "Done",
      "assignee": "Patirparkerr",
      "updated_at": "2026-11-06T07:29:02.000Z"
    }
  ]
  ```

---

### 2.4 Sinkronisasi GitHub Issues ke Tugas
Menarik issue dari repositori GitHub ke database lokal sebagai kartu tugas.

* **Method:** `POST`
* **Path:** `/api/v1/tasks/sync-github-issues` (atau `/tasks/sync-issues`)
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Berhasil sinkronisasi 5 issue dari GitHub",
    "count": 5
  }
  ```

---

### 2.4.1 Mutasi & Edit Kartu Tugas
Memperbarui judul tugas, developer penanggung jawab (*assignee*), serta status siklus kerja (*To Do*, *In Progress*, *Done*).

* **Method:** `PUT` / `PATCH`
* **Path:** `/api/v1/tasks/:id` (atau `/api/tasks/:id`)
* **Request Body:**
  ```json
  {
    "title": "Implementasi Autentikasi JWT & Guard",
    "assignee": "muhamadrafli16",
    "status": "Done"
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Tugas TASK-02 berhasil diperbarui.",
    "task": {
      "id": 2,
      "task_code": "TASK-02",
      "title": "Implementasi Autentikasi JWT & Guard",
      "assignee": "muhamadrafli16",
      "status": "Done"
    }
  }
  ```

---

### 2.5 Klasemen Kontributor Anggota
Menampilkan urutan kontribusi anggota tim terurut berdasarkan commit terbanyak.

* **Method:** `GET`
* **Path:** `/members`
* **Success Response (200 OK):**
  ```json
  [
    {
      "id": 5,
      "name": "denoyey",
      "github_username": "denoyey",
      "total_commits": 8,
      "tasks_done": 1
    }
  ]
  ```

---

### 2.6 Sinkronisasi Kontributor Nyata dari GitHub
Menarik data kontributor dan jumlah commit asli dari repositori GitHub.

* **Method:** `POST`
* **Path:** `/members/sync-github`
* **Success Response (200 OK):**
  ```json
  {
    "success": true,
    "message": "Berhasil menyinkronkan 1 kontributor asli dari GitHub.",
    "members": [...]
  }
  ```

---

### 2.7 Tambah Tugas & Anggota Nyata
* `POST /tasks`: Mendaftarkan kartu tugas baru (`taskCode`, `title`, `assignee`, `status`).
* `DELETE /tasks/:id`: Menghapus tugas dari sistem.
* `POST /members`: Mendaftarkan anggota kelompok nyata (`name`, `username`).
* `POST /members/clear-dummy`: Menghapus data contoh bawaan sistem.

---

### 2.8 Status Kesehatan Sistem
Menampilkan status kesiapan koneksi seluruh subsistem.

* **Method:** `GET`
* **Path:** `/status`
* **Success Response (200 OK):**
  ```json
  {
    "mysql": true,
    "discord": true,
    "github": true,
    "uptime": 1420.55,
    "timestamp": "2026-11-05T22:20:00.000Z"
  }
  ```

---

## 3. WebSocket Real-Time Event Contracts

SI-PATIR menggunakan **Socket.io** untuk memancarkan event ke semua klien yang terhubung.

### Event Name: `activity_update`

#### Payload Tipe A: `TASK_COMPLETED`
Dipancarkan saat pesan commit memuat kode penyelesaian tugas (`[done #TASK-XX]`):
```json
{
  "type": "TASK_COMPLETED",
  "author": "denoyey",
  "taskCode": "TASK-02",
  "taskTitle": "Integrasi Halaman Login & Auth",
  "commitMsg": "Fix bug tombol login [done #TASK-02]",
  "commitUrl": "https://github.com/denoyey/si-patir/commit/7a8b9c1",
  "time": "20:45:10"
}
```

#### Payload Tipe B: `COMMIT_PUSHED`
Dipancarkan saat ada commit biasa tanpa penyelesaian tugas:
```json
{
  "type": "COMMIT_PUSHED",
  "author": "denoyey",
  "commitMsg": "Refactor styling button",
  "commitUrl": "https://github.com/denoyey/si-patir/commit/8b9c1d2",
  "time": "20:46:22"
}
```

