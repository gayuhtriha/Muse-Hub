import type { BridgeChannel, MuseAccount } from "../utils/museWorkspaceLogic";

export const INITIAL_MUSE_ACCOUNTS: MuseAccount[] = [
  {
    id: "acc-strategist",
    containerId: "CTR-01",
    name: "Alya Pratama",
    handle: "@muse.strategi",
    email: "alya.strategi@muse-studio.id",
    role: "Riset Pasar & Strategi Produk",
    portalUrl: "https://muse.ai/",
    avatarUrl: "/src/assets/images/avatar_muse_strategist_1796435709834.jpg",
    status: "active",
    systemPrompt:
      "Fokus pada analisis posisi pasar, validasi masalah pengguna, metrik pertumbuhan, dan kerangka prioritas produk yang tajam berbasis data.",
    memoryContext:
      "Target kuartal ini: peluncuran paket langganan kreator B2B di Indonesia dengan target konversi 4.2%.",
    quickPrompts: [
      "Petakan 3 segmen pengguna prioritas untuk peluncuran bulan ini",
      "Susun hipotesis harga langganan 3 tier beserta metrik retensi",
    ],
    lastActiveAt: "09:42",
    messages: [
      {
        id: "m-101",
        senderRole: "user",
        senderLabel: "Operator",
        content:
          "Alya, rangkum fokus posisi produk kita sebelum dikirim ke akun kreatif Bima.",
        timestamp: "09:40",
      },
      {
        id: "m-102",
        senderRole: "assistant",
        senderLabel: "Alya Pratama",
        content:
          "Fokus utama kita adalah efisiensi operasional bagi agensi digital yang mengelola 5–20 klien sekaligus. Nilai jual utamanya bukan sekadar otomatisasi, melainkan konsistensi suara brand lintas kanal dalam satu ruang kerja terpusat.",
        timestamp: "09:42",
      },
    ],
  },
  {
    id: "acc-creative",
    containerId: "CTR-02",
    name: "Bima Santoso",
    handle: "@muse.kreatif",
    email: "bima.kreatif@muse-studio.id",
    role: "Direktur Kreatif & Copywriting",
    portalUrl: "https://muse.ai/",
    avatarUrl: "/src/assets/images/avatar_muse_creative_1796435710996.jpg",
    status: "active",
    systemPrompt:
      "Ahli narasi brand, headline kampanye yang bernas, naskah peluncuran, dan adaptasi nada komunikasi yang manusiawi tanpa klise iklan.",
    memoryContext:
      "Gaya bahasa brand: lugas, hangat, editorial modern, hindari jargon hiperbolis.",
    quickPrompts: [
      "Buat 3 variasi headline halaman utama dari brief strategi",
      "Tulis naskah email pengumuman fitur kolaborasi baru",
    ],
    lastActiveAt: "09:45",
    messages: [
      {
        id: "m-201",
        senderRole: "user",
        senderLabel: "Operator",
        content:
          "Siapkan kerangka nada komunikasi untuk kampanye agensi minggu depan.",
        timestamp: "09:44",
      },
      {
        id: "m-202",
        senderRole: "assistant",
        senderLabel: "Bima Santoso",
        content:
          "Kerangka narasi sudah siap: kita buka dengan kontras nyata antara kekacauan puluhan tab browser vs ketenangan satu meja kendali. Begitu brief metrik dari @muse.strategi masuk, saya akan turunkan menjadi 3 variasi headline utama.",
        timestamp: "09:45",
      },
    ],
  },
  {
    id: "acc-architect",
    containerId: "CTR-03",
    name: "Citra Wijaya",
    handle: "@muse.arsitek",
    email: "citra.teknis@muse-studio.id",
    role: "Arsitektur Sistem & Integrasi API",
    portalUrl: "https://muse.ai/",
    avatarUrl: "/src/assets/images/avatar_muse_architect_1796435711085.jpg",
    status: "active",
    systemPrompt:
      "Spesialis arsitektur perangkat lunak, keamanan isolasi sesi, desain skema API, dan evaluasi kelayakan teknis yang presisi.",
    memoryContext:
      "Standar sistem: isolasi storage per kontainer akun, batas latensi API di bawah 800ms, audit log terstruktur.",
    quickPrompts: [
      "Tinjau spesifikasi teknis untuk fitur sinkronisasi webhook",
      "Rancang skema payload JSON untuk pertukaran konteks antar agen",
    ],
    lastActiveAt: "09:30",
    messages: [
      {
        id: "m-301",
        senderRole: "assistant",
        senderLabel: "Citra Wijaya",
        content:
          "Kontainer CTR-03 aktif. Setiap sesi akun berjalan di ruang penyimpanan terpisah sehingga token, konteks memori, dan riwayat percakapan tidak saling bertabrakan.",
        timestamp: "09:30",
      },
    ],
  },
  {
    id: "acc-ops",
    containerId: "CTR-04",
    name: "Damar Kusuma",
    handle: "@muse.operasional",
    email: "damar.ops@muse-studio.id",
    role: "Operasional Klien & Dukungan Prioritas",
    portalUrl: "https://muse.ai/",
    avatarUrl: "/src/assets/images/avatar_muse_operations_1796435712214.jpg",
    status: "paused",
    systemPrompt:
      "Menangani SOP onboarding pelanggan enterprise, eskalasi tiket prioritas, dan penyusunan panduan implementasi langkah demi langkah.",
    memoryContext:
      "Menunggu jadwal gelombang onboarding klien enterprise batch Jumat.",
    quickPrompts: [
      "Susun daftar periksa onboarding 7 hari pertama untuk klien agensi",
      "Buat templat balasan eskalasi SLA prioritas tinggi",
    ],
    lastActiveAt: "Kemarin",
    messages: [
      {
        id: "m-401",
        senderRole: "assistant",
        senderLabel: "Damar Kusuma",
        content:
          "Sesi operasional siap diaktifkan kapan saja saat tim membutuhkan draf SOP atau simulasi tanya-jawab klien.",
        timestamp: "Kemarin",
      },
    ],
  },
];

export const INITIAL_BRIDGE_CHANNELS: BridgeChannel[] = [
  {
    id: "bridge-launch-campaign",
    name: "Sinkronisasi Strategi ↔ Kreatif",
    topic:
      "Menyelaraskan riset posisi produk (@muse.strategi) menjadi naskah kampanye peluncuran (@muse.kreatif) secara langsung tanpa pindah browser.",
    participantIds: ["acc-strategist", "acc-creative"],
    autoSyncMemory: true,
    updatedAt: "09:48",
    messages: [
      {
        id: "bm-1",
        senderType: "operator",
        senderName: "Operator",
        senderHandle: "@operator",
        content:
          "Hubungkan temuan segmen agensi dari Alya ke Bima untuk merumuskan pesan utama halaman peluncuran.",
        timestamp: "09:46",
      },
      {
        id: "bm-2",
        senderType: "muse_account",
        accountId: "acc-strategist",
        senderName: "Alya Pratama",
        senderHandle: "@muse.strategi",
        targetAccountHandle: "@muse.kreatif",
        content:
          "Data riset menunjukkan manajer agensi kehilangan rata-rata 45 menit per hari akibat berpindah profil browser untuk tiap akun AI klien. @muse.kreatif, tonjolkan penghematan waktu kerja dan kepastian konteks tidak tertukar.",
        timestamp: "09:47",
      },
      {
        id: "bm-3",
        senderType: "muse_account",
        accountId: "acc-creative",
        senderName: "Bima Santoso",
        senderHandle: "@muse.kreatif",
        targetAccountHandle: "@muse.strategi",
        content:
          "Diterima @muse.strategi. Usulan headline utama: \"Satu Ruang Kendali untuk Seluruh Akun Muse AI Anda — Tanpa Pindah Browser, Tanpa Konteks Tertukar.\" Saya juga menyiapkan sub-narasi tentang jembatan kolaborasi instan antar akun.",
        timestamp: "09:48",
      },
    ],
  },
  {
    id: "bridge-product-spec",
    name: "Validasi Produk ↔ Arsitektur",
    topic:
      "Menghubungkan kebutuhan fitur prioritas (@muse.strategi) dengan kelayakan teknis & skema sistem (@muse.arsitek) serta alur naskah UX (@muse.kreatif).",
    participantIds: ["acc-strategist", "acc-architect", "acc-creative"],
    autoSyncMemory: true,
    updatedAt: "09:35",
    messages: [
      {
        id: "bm-10",
        senderType: "muse_account",
        accountId: "acc-strategist",
        senderName: "Alya Pratama",
        senderHandle: "@muse.strategi",
        targetAccountHandle: "@muse.arsitek",
        content:
          "@muse.arsitek, klien agensi meminta agar hasil riset dari satu akun Muse bisa langsung diteruskan ke akun penulis tanpa salin-tempel manual.",
        timestamp: "09:33",
      },
      {
        id: "bm-11",
        senderType: "muse_account",
        accountId: "acc-architect",
        senderName: "Citra Wijaya",
        senderHandle: "@muse.arsitek",
        targetAccountHandle: "@muse.strategi",
        content:
          "Secara arsitektur sangat bersih: kita gunakan bus pesan terarah antar kontainer (CTR-01 → CTR-02) dengan metadata asal akun sehingga isolasi kredensial tetap terjaga sementara konteks terpilih mengalir aman.",
        timestamp: "09:35",
      },
    ],
  },
];

export const INITIAL_OPERATOR_NOTES: import("../utils/operatorNotesLogic").OperatorNote[] = [
  {
    id: "note-seed-1",
    title: "Eksperimen Struktur Paket & Ide Produk Q4",
    content:
      "Catatan pribadi operator (tidak dikirim ke akun AI mana pun):\n• Uji coba bundel layanan manajemen kreatif + audit bulanan untuk klien B2B menengah.\n• Bandingkan margin paket berlangganan kuartalan vs retainer bulanan sebelum rapat Jumat.",
    category: "ide",
    tags: ["monetisasi", "produk", "q4"],
    pinned: true,
    checklist: [
      {
        id: "chk-seed-1",
        text: "Finalisasi simulasi margin 3 paket layanan baru",
        done: true,
      },
      {
        id: "chk-seed-2",
        text: "Diskusikan jadwal uji coba terbatas bersama tim internal",
        done: false,
      },
      {
        id: "chk-seed-3",
        text: "Siapkan dokumen penawaran untuk 2 klien prioritas",
        done: false,
      },
    ],
    createdAt: "09:15",
    updatedAt: "09:50",
  },
  {
    id: "note-seed-2",
    title: "Agenda Evaluasi Internal & Tenggat Mingguan",
    content:
      "Daftar pengingat operasional kantor minggu ini:\n1. Senin 14:00 — Sinkronisasi beban kerja tim desain & penulis.\n2. Rabu 16:00 — Pemeriksaan kualitas aset sebelum tayang.\n3. Jumat 10:30 — Rekap metrik mingguan & arsip cadangan ruang kerja.",
    category: "agenda",
    tags: ["operasional", "rapat"],
    pinned: false,
    checklist: [
      {
        id: "chk-seed-4",
        text: "Kirim undangan kalender evaluasi Rabu sore",
        done: true,
      },
      {
        id: "chk-seed-5",
        text: "Ekspor cadangan JSON ruang kerja akhir pekan",
        done: false,
      },
    ],
    createdAt: "08:30",
    updatedAt: "09:20",
  },
  {
    id: "note-seed-3",
    title: "Bank Observasi & Sudut Pandang Editorial",
    content:
      "Kumpulan ide mentah dari percakapan dengan pelanggan minggu lalu:\n• Banyak pendiri bisnis kecil lebih peduli pada kepastian tindak lanjut harian daripada dasbor analitik yang rumit.\n• Gunakan analogi 'satu meja kerja rapi' untuk materi presentasi bulan depan.",
    category: "konten",
    tags: ["editorial", "observasi"],
    pinned: false,
    checklist: [],
    createdAt: "Kemarin",
    updatedAt: "Kemarin",
  },
];

