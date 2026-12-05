import type { BridgeChannel, MuseAccount } from "../utils/museWorkspaceLogic";
import type { OperatorNote } from "../utils/operatorNotesLogic";
import type { SharedCortexState } from "../utils/sharedCortexLogic";

export const INITIAL_SHARED_CORTEX: SharedCortexState = {
  globalEngineeringDna: [
    "• Pisahkan logika bisnis/state murni (src/utils/*) dari komponen antarmuka (src/components/*) agar setiap aturan dapat diuji secara deterministik.",
    "• Terapkan validasi skema masukan di kedua sisi (klien & server), batasi ukuran payload, dan jaga isolasi kredensial/cookie per kontainer CTR-XX.",
    "• Hindari mutasi state tersembunyi; gunakan fungsi transformasi murni yang mudah ditelusuri dan bebas efek samping lintas sesi.",
    "• Setiap fitur atau perbaikan wajib diverifikasi dengan unit test otomatis dan pemeriksaan tipe penuh sebelum rilis.",
  ].join("\n"),
  projectCapsules: [
    {
      id: "cap-modular-graph",
      slug: "modular-state-graph",
      name: "Arsitektur Modular & State Graph",
      accentColor: "indigo",
      summary:
        "Pola standar pengembangan aplikasi berkinerja tinggi dengan pemisahan state deterministik, grafik aliran data satu arah, dan antarmuka modular.",
      architecturePatterns:
        "- Gunakan state reducer/helper murni untuk transisi kompleks (navigasi riwayat tab, alokasi kontainer, dan perhitungan kuota memori).\n- Hindari ketergantungan silang antar-komponen UI; komunikasikan aksi melalui callback terketik tegas.",
      workflowRules:
        "- Tulis kontrak tipe TypeScript terlebih dahulu sebelum membuat komponen visual.\n- Uji batas ekstrem (string kosong, duplikasi ID, ukuran karakter maksimum) pada berkas *.test.ts.",
      lessonsLearned:
        "- Alokasi ID kontainer berbasis panjang array rentan bentrok saat entri tengah dihapus; selalu pindai nomor tertinggi yang aktif.\n- Sinkronisasi URL iframe internal tidak boleh memicu remount DOM agar sesi input pengguna tidak hilang.",
      updatedAt: "09:50",
      sourceContainerIds: ["CTR-01", "CTR-03"],
    },
    {
      id: "cap-multi-agent-ops",
      slug: "multi-agent-automation",
      name: "Sistem Automasi & Orkestrasi Multi-Agen",
      accentColor: "emerald",
      summary:
        "Kerangka serah-terima pekerjaan lintas akun spesialis (Strategi → Arsitektur → Kreatif → Operasional) dengan paket konteks terukur.",
      architecturePatterns:
        "- Gunakan bus pesan terarah dengan penanda kontainer asal (CTR-XX) dan anggaran memori proporsional di bawah batas token/karakter server.\n- Sediakan paket Markdown Context Handshake untuk bootstrap akun baru di tab web eksternal.",
      workflowRules:
        "- Setiap giliran estafet antar-akun harus menghasilkan keputusan konkret atau artefak siap pakai untuk akun berikutnya.\n- Catat intisari keputusan ke Episodic Bus agar akun baru tidak mengulang diskusi dari nol.",
      lessonsLearned:
        "- Pertumbuhan memori otomatis tanpa batas menyebabkan pembengkakan payload; gunakan pemangkasan proporsional per segmen.\n- Pisahkan catatan pribadi operator dari memori agen kecuali dipromosikan secara eksplisit.",
      updatedAt: "09:48",
      sourceContainerIds: ["CTR-01", "CTR-02", "CTR-04"],
    },
  ],
  episodicBus: [
    {
      id: "ep-seed-1",
      containerId: "CTR-03",
      accountName: "Citra Wijaya",
      projectId: "cap-modular-graph",
      decisionSummary:
        "Menetapkan batas komposisi memori efektif <= 5.700 karakter dengan pembagian proporsional Lokal, Global DNA, Kapsul Proyek, dan Episodic Bus.",
      timestamp: "09:49",
    },
    {
      id: "ep-seed-2",
      containerId: "CTR-01",
      accountName: "Alya Pratama",
      projectId: "cap-multi-agent-ops",
      decisionSummary:
        "Memprioritaskan segmen agensi multi-klien yang membutuhkan transfer pola arsitektur instan saat membuka akun Muse baru.",
      timestamp: "09:47",
    },
    {
      id: "ep-seed-3",
      containerId: "CTR-02",
      accountName: "Bima Santoso",
      projectId: "cap-multi-agent-ops",
      decisionSummary:
        "Menyelaraskan format Context Handshake Packet berbasis Markdown agar mudah ditempel langsung ke sesi web muse.ai baru.",
      timestamp: "09:45",
    },
  ],
};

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
    accentColor: "indigo",
    inheritGlobalDna: true,
    subscribedCapsuleIds: ["cap-modular-graph", "cap-multi-agent-ops"],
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
          "Fokus utama kita adalah efisiensi operasional bagi agensi digital yang mengelola 5–20 klien sekaligus. Nilai jual utamanya bukan sekadar otomatisasi, melainkan konsistensi arsitektur & suara brand lintas akun dalam satu ruang kendali.",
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
    accentColor: "cyan",
    inheritGlobalDna: true,
    subscribedCapsuleIds: ["cap-multi-agent-ops"],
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
          "Kerangka narasi sudah siap: kita buka dengan kontras nyata antara kekacauan puluhan tab browser vs ketenangan satu meja kendali dengan memori proyek bersama. Begitu brief metrik dari @muse.strategi masuk, saya turunkan menjadi 3 variasi headline utama.",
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
    accentColor: "emerald",
    inheritGlobalDna: true,
    subscribedCapsuleIds: ["cap-modular-graph", "cap-multi-agent-ops"],
    status: "active",
    systemPrompt:
      "Spesialis arsitektur perangkat lunak, keamanan isolasi sesi, desain skema API, dan evaluasi kelayakan teknis yang presisi.",
    memoryContext:
      "Standar sistem: isolasi storage per kontainer akun, batas latensi API di bawah 800ms, komposisi memori terukur <= 5.700 karakter.",
    quickPrompts: [
      "Tinjau spesifikasi teknis untuk fitur sinkronisasi kapsul proyek",
      "Rancang skema payload JSON untuk pertukaran konteks antar agen",
    ],
    lastActiveAt: "09:30",
    messages: [
      {
        id: "m-301",
        senderRole: "assistant",
        senderLabel: "Citra Wijaya",
        content:
          "Kontainer CTR-03 aktif dan terhubung ke Shared Engineering Cortex. Setiap akun kini dapat mewarisi Global Engineering DNA dan Kapsul Proyek terpilih tanpa melanggar isolasi cookie tab.",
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
    accentColor: "amber",
    inheritGlobalDna: true,
    subscribedCapsuleIds: ["cap-multi-agent-ops"],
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
          "Sesi operasional siap diaktifkan kapan saja saat tim membutuhkan draf SOP atau paket orientasi akun baru.",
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
          "Data riset menunjukkan manajer agensi kehilangan rata-rata 45 menit per hari akibat berpindah profil browser dan mengulang penjelasan konteks proyek di akun baru. @muse.kreatif, tonjolkan keunggulan Shared Cortex dan kepastian sesi terisolasi.",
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
          "Diterima @muse.strategi. Usulan headline utama: \"Satu Ruang Kendali untuk Seluruh Akun Muse AI Anda — Akun Baru Langsung Mewarisi Pola Proyek Sebelumnya.\" Saya juga menyiapkan sub-narasi tentang jembatan kolaborasi instan.",
        timestamp: "09:48",
      },
    ],
  },
  {
    id: "bridge-product-spec",
    name: "Validasi Produk ↔ Arsitektur",
    topic:
      "Menghubungkan kebutuhan fitur prioritas (@muse.strategi) dengan kelayakan teknis & skema Shared Cortex (@muse.arsitek) serta alur naskah UX (@muse.kreatif).",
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
          "@muse.arsitek, bagaimana cara terbaik agar akun Muse ke-5 yang baru dibuat langsung paham standar coding dan pola dari proyek sebelumnya?",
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
          "Kita kombinasikan Global Engineering DNA + Kapsul Pola Proyek terpilih di Shared Cortex untuk sesi internal, serta paket Markdown Context Handshake 1-klik untuk tab web muse.ai eksternal.",
        timestamp: "09:35",
      },
    ],
  },
];

export const INITIAL_OPERATOR_NOTES: OperatorNote[] = [
  {
    id: "note-seed-1",
    title: "Eksperimen Struktur Paket & Ide Produk Q4",
    content:
      "Catatan pribadi operator (tidak dikirim ke akun AI mana pun kecuali dipromosikan manual):\n• Uji coba bundel layanan manajemen kreatif + audit bulanan untuk klien B2B menengah.\n• Bandingkan margin paket berlangganan kuartalan vs retainer bulanan sebelum rapat Jumat.",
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
      "Kumpulan ide mentah dari percakapan dengan pelanggan minggu lalu:\n• Banyak pendiri bisnis kecil lebih peduli pada kepastian tindak lanjut harian daripada dasbor analitik yang rumit.\n• Gunakan analogi 'satu ruang komando rapi' untuk materi presentasi bulan depan.",
    category: "konten",
    tags: ["editorial", "observasi"],
    pinned: false,
    checklist: [],
    createdAt: "Kemarin",
    updatedAt: "Kemarin",
  },
];
