/** Venue POS mock-ups shown in the carousel under the hero. Copy and figures are illustrative demo data. */
export type PosRow = {
  tag: string
  tagCls: string
  name: string
  sub: string
  /** Right-hand value (a timer, an idle state or the next slot). */
  val: string
  valCls: string
  /** 'up' counts up from `val`, 'down' counts down from it; omitted = static text. */
  live?: 'up' | 'down'
  btn: string
  btnCls: string
  toast: string
}

export type PosSlide = {
  label: string
  badge: string
  kpis: [string, string][]
  listTitle: string
  status: string
  rows: PosRow[]
  shopBadge: string
  shopInitial: string
  shop: string
  shopStatus: string
  pickTitle: string
  options: [string, string][]
  times: string[]
  activeTime: number
  depLabel: string
  depAmt: string
  bookBtn: string
  bookToast: string
}

export const POS_SLIDES: PosSlide[] = [
  {
    label: "Gaming & VR",
    badge: "bg-[#8b2242]",
    kpis: [["Active Stations", "14 / 16"], ["Today's Revenue", "₹48,250"], ["Overtime Leak", "₹0"]],
    listTitle: "Live Stations",
    status: "● Timers Active",
    rows: [
      { tag: "PS5-1", tagCls: "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]", name: "Arjun Sharma", sub: "Tekken 8 · +2 Cold Coffee", val: "01:42:15", valCls: "text-[#8b2242]", live: 'up', btn: "Bill · ₹510", btnCls: "bg-[#8b2242] hover:bg-[#6f1a34] text-white", toast: "GST Invoice generated for Arjun Sharma (₹510.00) — Sent via UPI & WhatsApp!" },
      { tag: "PC-04", tagCls: "bg-[#faf5ff] text-[#6f1a34] border-[#e6d3d8]", name: "Team Vortex (5v5)", sub: "Valorant · ₹500 Deposit Paid", val: "00:38:40", valCls: "text-emerald-700", live: 'down', btn: "+ Food KOT", btnCls: "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]", toast: "KOT ticket created for Team Vortex: 2× Loaded Nachos — Dispatched to Kitchen!" },
      { tag: "VR-A", tagCls: "bg-emerald-50 text-emerald-700 border-emerald-200", name: "VR Pod A", sub: "Available · ₹350/hr", val: "Idle", valCls: "text-[#7d6d73]", btn: "Start Walk-in", btnCls: "bg-[#2c1b21] hover:bg-[#432932] text-white", toast: "Walk-in timer started for VR Pod A at ₹350/hr! Session is now live." },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "P",
    shop: "PlayZone Arena",
    shopStatus: "Open",
    pickTitle: "Pick Station & Slot",
    options: [["PS5 Lounge", "₹180/hr"], ["RTX 4080 Rig", "₹150/hr"]],
    times: ["6:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "UPI Deposit",
    depAmt: "₹100",
    bookBtn: "Book & Pay Deposit →",
    bookToast: "Booking confirmed for PS5 Lounge @ 7 PM! Advance deposit ₹100 received via UPI.",
  },
  {
    label: "Sports Turfs",
    badge: "bg-emerald-700",
    kpis: [["Slots Booked", "18 / 20"], ["Today's Revenue", "₹54,600"], ["No-Show Loss", "₹0"]],
    listTitle: "Courts & Relays",
    status: "● Relays Synced",
    rows: [
      { tag: "TURF-1", tagCls: "bg-emerald-50 text-emerald-800 border-emerald-200", name: "7v7 Box Turf", sub: "Rohit · Floodlights ON", val: "00:41:50", valCls: "text-[#8b2242]", btn: "Collect ₹1,500", btnCls: "bg-[#8b2242] hover:bg-[#6f1a34] text-white", toast: "Balance ₹1,500 collected via UPI! Invoice #TURF-810 sent on WhatsApp." },
      { tag: "CRT-A", tagCls: "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]", name: "Pickleball Court A", sub: "4 Players · Paid Online", val: "00:22:10", valCls: "text-emerald-700", btn: "+ Add Drinks", btnCls: "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]", toast: "Added 4× Electrolyte Drinks (₹240) to Pickleball Court A tab!" },
      { tag: "TURF-2", tagCls: "bg-[#f8f5f6] text-[#7d6d73] border-[#e6d3d8]", name: "5v5 Cricket Pitch", sub: "Available · Lights OFF", val: "9:30 PM Next", valCls: "text-[#7d6d73]", btn: "Book Walk-in", btnCls: "bg-[#2c1b21] hover:bg-[#432932] text-white", toast: "Walk-in slot booked for 5v5 Cricket Pitch! Floodlights powered ON." },
    ],
    shopBadge: "bg-emerald-700",
    shopInitial: "K",
    shop: "KickOff Turf",
    shopStatus: "Live Slots",
    pickTitle: "Pick Pitch & Time",
    options: [["7v7 Box Turf", "₹2,000/hr"], ["Pickleball Court", "₹800/hr"]],
    times: ["7:00 PM", "8:00 PM", "9:00 PM"],
    activeTime: 1,
    depLabel: "50% Token UPI",
    depAmt: "₹1,000",
    bookBtn: "Lock Turf Slot →",
    bookToast: "Turf slot locked for 8:00 PM! WhatsApp gate QR sent.",
  },
  {
    label: "Bowling & Cue",
    badge: "bg-amber-600",
    kpis: [["Lanes & Tables", "10 / 12"], ["Today's Revenue", "₹61,400"], ["Unbilled Time", "₹0"]],
    listTitle: "Lanes & Tables",
    status: "● Lamps Auto-Controlled",
    rows: [
      { tag: "LANE-4", tagCls: "bg-amber-50 text-amber-900 border-amber-200", name: "Bowling Lane 04", sub: "6 Guests · 6 Shoes Out", val: "Frame 7/10", valCls: "text-[#8b2242]", btn: "Bill · ₹3,420", btnCls: "bg-[#8b2242] hover:bg-[#6f1a34] text-white", toast: "6 Shoe pairs checked in & ₹3,420 bill settled for Bowling Lane 04!" },
      { tag: "SNK-02", tagCls: "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]", name: "Snooker Table #2", sub: "Kabir & Dev · Lamp ON", val: "01:14:22", valCls: "text-emerald-700", btn: "+ Table KOT", btnCls: "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]", toast: "Added Club Sandwich KOT to Snooker Table #2 tab!" },
      { tag: "POOL-1", tagCls: "bg-[#f8f5f6] text-[#7d6d73] border-[#e6d3d8]", name: "8-Ball Pool #1", sub: "Ready · Lamp OFF", val: "Idle", valCls: "text-[#7d6d73]", btn: "Start Table", btnCls: "bg-[#2c1b21] hover:bg-[#432932] text-white", toast: "Snooker/Pool Table #1 overhead lamp switched ON & timer started!" },
    ],
    shopBadge: "bg-amber-600",
    shopInitial: "S",
    shop: "Strike & Cue",
    shopStatus: "2 Open",
    pickTitle: "Select Lane or Table",
    options: [["VIP Bowling Lane", "₹450/game"], ["Snooker Table", "₹360/hr"]],
    times: ["6:30 PM", "7:30 PM", "8:30 PM"],
    activeTime: 1,
    depLabel: "Lane Deposit",
    depAmt: "₹500",
    bookBtn: "Reserve Lane →",
    bookToast: "Bowling Lane reserved! Show QR at shoe counter.",
  },
  {
    label: "Jump & Laser",
    badge: "bg-sky-700",
    kpis: [["Floor Capacity", "42 / 50"], ["Today's Revenue", "₹72,900"], ["QR Waivers", "146 Signed"]],
    listTitle: "Active Batches",
    status: "● Turnstile Online",
    rows: [
      { tag: "BLUE", tagCls: "bg-sky-50 text-sky-900 border-sky-200", name: "Trampoline Batch B", sub: "24 Guests · Waivers OK", val: "00:18:30", valCls: "text-[#8b2242]", btn: "Announce Exit", btnCls: "bg-[#8b2242] hover:bg-[#6f1a34] text-white", toast: "Audio PA announcement & floor alert triggered for Blue Wristband Batch!" },
      { tag: "LSR-1", tagCls: "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]", name: "Laser Arena · Round 8", sub: "16 Vests Active", val: "00:09:15", valCls: "text-emerald-700", btn: "+ Queue Next", btnCls: "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]", toast: "Next Laser Tag batch queued! 12 pre-booked guests notified." },
      { tag: "GATE", tagCls: "bg-emerald-50 text-emerald-800 border-emerald-200", name: "7:00 PM Green Batch", sub: "7 Spots Available", val: "18/25 Sold", valCls: "text-[#7d6d73]", btn: "Issue Pass", btnCls: "bg-[#2c1b21] hover:bg-[#432932] text-white", toast: "Wristband & Grip Socks thermal ticket printed in 1.2s!" },
    ],
    shopBadge: "bg-sky-700",
    shopInitial: "B",
    shop: "BounceX Park",
    shopStatus: "Skip Queue",
    pickTitle: "Select Batch Pass",
    options: [["1-Hr Jump Pass", "₹599 + Socks"], ["2× Laser Games", "₹550 / guest"]],
    times: ["6:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Waiver Signed · Total",
    depAmt: "₹599",
    bookBtn: "Get Turnstile QR →",
    bookToast: "Turnstile QR generated! Scan directly at entry gate.",
  },
  {
    label: "FEC & Café",
    badge: "bg-purple-800",
    kpis: [["RFID Guests", "94 Active"], ["Today's Revenue", "₹1,12,800"], ["Kitchen Queue", "7 KOTs"]],
    listTitle: "Wallets & Folios",
    status: "● Unified Folio Sync",
    rows: [
      { tag: "RFID-88", tagCls: "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]", name: "Meera Kapoor", sub: "4 Wristbands · ₹2,150 Bal", val: "₹4,850", valCls: "text-[#2c1b21]", btn: "Top-up RFID", btnCls: "bg-[#8b2242] hover:bg-[#6f1a34] text-white", toast: "₹1,000 bonus top-up credited to Meera Kapoor RFID Wallet!" },
      { tag: "KOT-124", tagCls: "bg-amber-50 text-amber-900 border-amber-200", name: "Table 4 + PS5-2", sub: "Merged Play & Food Tab", val: "₹1,940", valCls: "text-emerald-700", btn: "Split Bill", btnCls: "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]", toast: "Split-tender invoice ready: ₹1,000 UPI + ₹940 Card for Table 4!" },
      { tag: "PARTY", tagCls: "bg-[#f8f5f6] text-[#6f1a34] border-[#e6d3d8]", name: "Birthday Zone A", sub: "15 Kids · Games + Food", val: "Folio Open", valCls: "text-[#7d6d73]", btn: "Print Folio", btnCls: "bg-[#2c1b21] hover:bg-[#432932] text-white", toast: "Consolidated GST Master Folio printed for Birthday Zone A!" },
    ],
    shopBadge: "bg-purple-800",
    shopInitial: "V",
    shop: "VibeBox FEC",
    shopStatus: "Combo Deal",
    pickTitle: "Choose Pass or Wallet",
    options: [["All-Access Gold", "₹1,299 Combo"], ["RFID Wallet", "₹1,000 + ₹200"]],
    times: ["Today", "Sat", "Sun"],
    activeTime: 0,
    depLabel: "Instant Wristband QR",
    depAmt: "₹1,299",
    bookBtn: "Activate Wristband →",
    bookToast: "All-Access Gold Combo booked! Tap QR at RFID kiosk.",
  },
]
