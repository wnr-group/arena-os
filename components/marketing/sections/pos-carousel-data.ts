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
  /** Short venue name shown on the tab pills above the carousel. */
  tab: string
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

const PRIMARY = "bg-[#8b2242] hover:bg-[#6f1a34] text-white"
const SOFT = "bg-[#f6dde3] hover:bg-[#ecd0d8] text-[#6f1a34]"
const DARK = "bg-[#2c1b21] hover:bg-[#432932] text-white"
const TAG_ROSE = "bg-[#fceef1] text-[#8b2242] border-[#f2d6dd]"
const TAG_GREEN = "bg-emerald-50 text-emerald-800 border-emerald-200"
const TAG_AMBER = "bg-amber-50 text-amber-900 border-amber-200"
const TAG_NEUTRAL = "bg-[#f8f5f6] text-[#7d6d73] border-[#e6d3d8]"

export const POS_SLIDES: PosSlide[] = [
  {
    label: "Employee Management",
    tab: "Salons",
    badge: "bg-[#8b2242]",
    kpis: [["Stylists On Shift", "6 / 8"], ["Chair Occupancy", "86%"], ["Rebook Rate", "Top"]],
    listTitle: "Salons & Grooming",
    status: "● Live Sync",
    rows: [
      { tag: "RK", tagCls: TAG_ROSE, name: "Rhea Kapoor · Senior Stylist", sub: "Chair 02 · Balayage & Cut (Until 6:30 PM)", val: "₹3,200", valCls: "text-[#8b2242]", btn: "Checkout", btnCls: PRIMARY, toast: "Checked out Chair 02 & logged Rhea commission!" },
      { tag: "AM", tagCls: TAG_GREEN, name: "Aman Mehta · Spa Specialist", sub: "PIN Clocked-In 10:00 AM · Next Slot Free", val: "Available", valCls: "text-emerald-700", btn: "Assign Walk-in", btnCls: DARK, toast: "Walk-in assigned to Aman Mehta — chair reserved!" },
      { tag: "PAY", tagCls: TAG_NEUTRAL, name: "Attendance & Commission", sub: "PIN Clock-Ins & Monthly Commission Export", val: "This month", valCls: "text-[#7d6d73]", btn: "Run Payroll", btnCls: SOFT, toast: "Stylist payroll & attendance sheet exported!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "A",
    shop: "Atelier Hair & Spa",
    shopStatus: "Pick Stylist",
    pickTitle: "Pick Stylist & Slot",
    options: [["Rhea Kapoor", "Next: 7:00 PM"], ["Aman Mehta", "Next: 5:30 PM"]],
    times: ["5:30 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Zero Double-Booked Chairs",
    depAmt: "Live Roster",
    bookBtn: "Confirm Stylist Slot →",
    bookToast: "Salon appointment booked with Rhea Kapoor @ 7:00 PM!",
  },
  {
    label: "Booking Management",
    tab: "Gaming",
    badge: "bg-[#8b2242]",
    kpis: [["Stations Active", "14 / 16"], ["Walk-in Queue", "3 Teams"], ["Hourly Load", "88%"]],
    listTitle: "Gaming / Arcade",
    status: "● Live Sync",
    rows: [
      { tag: "PS5-1", tagCls: TAG_ROSE, name: "Arjun Sharma", sub: "Tekken 8 · Auto-Lock at 00:00", val: "01:42:15", valCls: "text-[#8b2242]", live: 'up', btn: "Checkout · ₹510", btnCls: PRIMARY, toast: "GST Invoice generated for Arjun Sharma (₹510.00)!" },
      { tag: "PC-04", tagCls: "bg-[#faf5ff] text-[#6f1a34] border-[#e6d3d8]", name: "Team Vortex (5v5)", sub: "Valorant · ₹500 Deposit Paid", val: "00:38:40", valCls: "text-emerald-700", live: 'down', btn: "+ Add Food KOT", btnCls: SOFT, toast: "Added 2× Loaded Nachos to Team Vortex KOT!" },
      { tag: "VR-A", tagCls: TAG_GREEN, name: "VR Pod A", sub: "Idle Walk-in · ₹350/hr", val: "Idle", valCls: "text-[#7d6d73]", btn: "Start Timer", btnCls: DARK, toast: "Walk-in timer started for VR Pod A!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "N",
    shop: "Nexus Gaming Arcade",
    shopStatus: "Open",
    pickTitle: "Pick Station & Slot",
    options: [["PS5 Pro Pod", "₹180/hr"], ["RTX 4080 Rig", "₹150/hr"]],
    times: ["6:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Advance via UPI",
    depAmt: "₹100",
    bookBtn: "Book & Pay Deposit →",
    bookToast: "PS5 Pro Pod reserved @ 7 PM! Advance ₹100 received via UPI.",
  },
  {
    label: "Website Management",
    tab: "Studios",
    badge: "bg-[#8b2242]",
    kpis: [["Direct Web Slots", "82%"], ["Room Advances", "₹29,500"], ["Booking Conv", "6.9%"]],
    listTitle: "Dance & Recording Studios",
    status: "● GST POS Synced",
    rows: [
      { tag: "BOOTH-A", tagCls: TAG_ROSE, name: "Acoustic Vocal Booth A", sub: "5:00–7:00 PM · +Mic Rig · GST Bill #ST-418", val: "UPI Adv Paid", valCls: "text-emerald-700", btn: "Check In & Print GST", btnCls: PRIMARY, toast: "Booth A checked in & GST invoice queued on POS!" },
      { tag: "HALL-B", tagCls: TAG_NEUTRAL, name: "Mirror Dance Hall B", sub: "Sprung Floor · Direct ₹900/hr + 0% UPI", val: "8 PM Open", valCls: "text-[#7d6d73]", btn: "Publish Slot Live", btnCls: SOFT, toast: "Published 8 PM Mirror Hall slot to soundstage.arenaos.in!" },
      { tag: "WEB", tagCls: TAG_GREEN, name: "soundstage.arenaos.in", sub: "Custom domain · 18% CGST/SGST Ready", val: "0% Fee", valCls: "text-emerald-700", btn: "View Site", btnCls: DARK, toast: "Studio website live on soundstage.arenaos.in — 0% commission on every booking!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "S",
    shop: "SoundStage & Dance Co.",
    shopStatus: "0% Markup",
    pickTitle: "Pick Room & Slot",
    options: [["Acoustic Booth A", "₹1,100/hr"], ["Mirror Hall B", "₹900/hr"]],
    times: ["5:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Direct UPI · Zero Aggregator Fee",
    depAmt: "₹1,100",
    bookBtn: "Pay Deposit & Lock Room →",
    bookToast: "Studio session booked on your custom website with 0% commission!",
  },
  {
    label: "Billing & Payments",
    tab: "Turfs",
    badge: "bg-emerald-700",
    kpis: [["Turf Collection", "₹46,800"], ["Balance Dues", "₹2,400"], ["0% UPI Share", "92%"]],
    listTitle: "Outdoor & Sports Turfs",
    status: "● Live Sync",
    rows: [
      { tag: "TURF-A", tagCls: TAG_GREEN, name: "Turf A (7v7 Floodlit)", sub: "Split Folio #T-908 · Pitch ₹2,200 + Crate ₹400", val: "₹2,600", valCls: "text-[#8b2242]", btn: "Collect & Print GST", btnCls: PRIMARY, toast: "Balance ₹1,300 settled & thermal GST bill sent via WhatsApp!" },
      { tag: "UPI", tagCls: TAG_ROSE, name: "50% UPI Advance", sub: "₹1,300 paid · Balance split UPI / Cash", val: "-₹1,300", valCls: "text-emerald-700", btn: "Split Balance", btnCls: SOFT, toast: "WhatsApp split-payment UPI link sent to squad members!" },
      { tag: "RELAY-2", tagCls: TAG_NEUTRAL, name: "Floodlight Relay #2", sub: "Auto-powers off at 21:00 unless extended", val: "Armed", valCls: "text-emerald-700", btn: "Extend", btnCls: DARK, toast: "Floodlight Relay #2 extended by 30 minutes!" },
    ],
    shopBadge: "bg-emerald-700",
    shopInitial: "K",
    shop: "KickOff Outdoor Turf",
    shopStatus: "GST Ready",
    pickTitle: "Pick Pitch & Time",
    options: [["Turf A · 8–10 PM", "₹2,200"], ["Electrolytes & Bibs", "₹400"]],
    times: ["7:00 PM", "8:00 PM", "9:00 PM"],
    activeTime: 1,
    depLabel: "Balance After 50% Adv",
    depAmt: "₹1,300",
    bookBtn: "Split Balance via UPI →",
    bookToast: "WhatsApp split-payment UPI link sent to squad members!",
  },
  {
    label: "Kitchen Management",
    tab: "Café",
    badge: "bg-amber-600",
    kpis: [["Occupied Tables", "11 / 14"], ["Open KOTs", "6 Active"], ["Kitchen Speed", "7m Avg"]],
    listTitle: "Café & Lounge",
    status: "● Live Sync",
    rows: [
      { tag: "T-04", tagCls: TAG_AMBER, name: "2× Iced Matcha, Pesto Toast", sub: "Table 04 · KOT #104 · Merged Tab", val: "₹640", valCls: "text-[#8b2242]", btn: "Settle Tab →", btnCls: PRIMARY, toast: "GST Invoice generated for Table 04 (₹640.00)!" },
      { tag: "B-02", tagCls: TAG_GREEN, name: "Cold Brew Carafe + Truffle Fries", sub: "Booth 02 · Auto-Accept QR Order", val: "Ready", valCls: "text-emerald-700", btn: "Bump KOT Ready", btnCls: SOFT, toast: "Marked KOT #105 served at Booth 02!" },
      { tag: "STOCK", tagCls: TAG_NEUTRAL, name: "Oat Milk & Arabica Beans", sub: "Auto-synced on every order", val: "In sync", valCls: "text-[#7d6d73]", btn: "View Stock", btnCls: DARK, toast: "Live kitchen inventory refreshed!" },
    ],
    shopBadge: "bg-amber-600",
    shopInitial: "C",
    shop: "Roast & Co. Café",
    shopStatus: "Table 04 QR",
    pickTitle: "Order from Your Table",
    options: [["Pour Over + Brioche", "₹420"], ["Hazelnut Cold Coffee", "₹220"]],
    times: ["Bar", "Hot Kitchen", "Both"],
    activeTime: 2,
    depLabel: "Instant KDS Sync · <1s KOT",
    depAmt: "₹640",
    bookBtn: "Send Order to Kitchen →",
    bookToast: "QR order routed straight to Café KDS!",
  },
]
