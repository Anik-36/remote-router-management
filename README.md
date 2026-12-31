server-> cd ~/circle_software/remote-router-management
./run-project.sh server


# Remote Router Management — Backend & Architecture README

ISP-এর জন্য রিমোট রাউটার ম্যানেজমেন্ট ব্যাকএন্ড (`server`) এবং অপারেশনাল আর্কিটেকচার ডকুমেন্টেশন। এই সেটআপে **Node.js (ESM)**, **pnpm**, **Express**, **PostgreSQL**, **Prisma** এবং **Socket.io** ব্যবহার করা হয়েছে—কোনো `controller`, `validation` বা `utils` ফাইল ছাড়াই `src/config`, `src/middlewares` এবং `src/routes/index.js` কাঠামোয়।

---

## ১. কেন TR-069 / TR-369 প্রয়োজন?

গ্রাহকের রাউটার সাধারণত CGNAT, Private IP বা NAT-এর পেছনে থাকে; ফলে ISP-এর ওয়েবসাইট বা ক্লাউড সার্ভার থেকে সরাসরি ব্রাউজারের মাধ্যমে লোকাল নেটওয়ার্কে ঢোকা যায় না।

* **TR-069 (CWMP):** CPE WAN Management Protocol — রাউটার নিজেই **ACS (Auto Configuration Server)**-এর সাথে সংযোগ করে কনফিগারেশন, ফার্মওয়্যার ও ডায়াগনস্টিকস চালায়।
* **TR-369 (USP):** User Services Platform — TR-069-এর আধুনিক উত্তরসূরি; একাধিক কন্ট্রোলার, **MQTT / WebSocket / STOMP** এবং রিয়েল-টাইম অপারেশন সাপোর্ট করে।

> **গুরুত্বপূর্ণ নীতি:** রাউটারের স্পিড টেস্ট দিয়ে সবসময় গ্রাহকের ফোনের Wi-Fi স্পিড বোঝা যায় না। WAN লিংক ভালো থাকলেও 2.4 GHz congestion, দুর্বল সিগন্যাল বা ডিভাইস সীমাবদ্ধতার কারণে ফোনের স্পিড কম হতে পারে।

---

## ২. আলাদা আলাদা ডায়াগনস্টিক টেস্ট

| # | টেস্ট | কী মাপে | সমস্যা কোথায় তা বোঝার উপায় |
|---|---|---|---|
| 1 | **Router → ISP Gateway Ping** | আপস্ট্রিম গেটওয়ের ল্যাটেন্সি ও প্যাকেট লস | লস বা হাই পিং হলে last-mile / access লিংক বা গেটওয়ে সমস্যা। |
| 2 | **Router → Internet Server Ping** | পাবলিক DNS/CDN/Internet সার্ভারের RTT | গেটওয়ে ঠিক থাকলে কিন্তু এটি খারাপ হলে transit / upstream রাউটিং সমস্যা। |
| 3 | **Customer Phone → Internet Server Speed Test** | গ্রাহকের ফোন থেকে প্রকৃত ডাউনলোড/আপলোড ও জিটার | WAN ঠিক কিন্তু ফোন স্লো হলে Wi-Fi band, RSSI বা ডিভাইস সমস্যা। |
| 4 | **Router WAN Interface Statistics** | Link status, RX/TX bytes, CRC/error/drop, negotiated speed | Physical/optical/Ethernet error বা duplex mismatch ধরতে সাহায্য করে। |

---

## ৩. Zero-Touch Onboarding Flow

```
[1. Customer Router Purchase]
        │
        ▼
[2. Connect to ISP Network]
        │
        ▼
[3. Register with ACS (TR-069) / USP Controller (TR-369)]
        │
        ▼
[4. Router Appears on ISP Web Portal]
        │
        ▼
[5. Employee Selects Configuration Profile]
        │
        ▼
[6. Server Pushes Configuration (PPPoE / VLAN / Wi-Fi / DNS)]
        │
        ▼
[7. Router Applies Configuration]
        │
        ▼
[8. Automated Connection & Diagnostics Test]
        │
        ▼
[9. Setup Complete]

---

```
# Environment Configuration (`.env`)

প্রজেক্টের `server/` ফোল্ডারে একটি `.env` ফাইল তৈরি করে নিচের কনফিগারেশনগুলো বসান:

```env
# Application Environment
NODE_ENV=development

# Debug Configuration
DEBUG_MODE=true
PRISMA_LOG_QUERIES=false

# Server Configuration
PORT=5000

# Database Configuration
DATABASE_URL="Your Database URL"

# Frontend Configuration
CLIENT_URL="http://localhost:3000"