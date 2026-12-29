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
    label: "Booking Management",
    tab: "Gaming Cafe",
    badge: "bg-[#8b2242]",
    kpis: [["Stations Active", "14 / 16"], ["Walk-in Queue", "3 Teams"], ["Hourly Load", "88%"]],
    listTitle: "Gaming Cafe",
    status: "● Live Sync",
    rows: [
      { tag: "PS5-1", tagCls: TAG_ROSE, name: "Arjun Sharma", sub: "Tekken 8 · Auto-Lock at 00:00", val: "01:42:15", valCls: "text-[#8b2242]", live: 'up', btn: "Checkout · ₹510", btnCls: PRIMARY, toast: "GST Invoice generated for Arjun Sharma (₹510.00)!" },
      { tag: "PC-04", tagCls: "bg-[#faf5ff] text-[#6f1a34] border-[#e6d3d8]", name: "Team Vortex (5v5)", sub: "Valorant · ₹500 Deposit Paid", val: "00:38:40", valCls: "text-emerald-700", live: 'down', btn: "+ Add Food KOT", btnCls: SOFT, toast: "Added 2× Loaded Nachos to Team Vortex KOT!" },
      { tag: "PC-09", tagCls: TAG_GREEN, name: "RTX Rig 09", sub: "Idle Walk-in · ₹150/hr", val: "Idle", valCls: "text-[#7d6d73]", btn: "Start Timer", btnCls: DARK, toast: "Walk-in timer started for RTX Rig 09!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "N",
    shop: "Nexus Gaming Cafe",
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
    label: "Kitchen Management",
    tab: "Restaurant",
    badge: "bg-amber-600",
    kpis: [["Occupied Tables", "18 / 24"], ["Open KOTs", "9 Active"], ["Avg Ticket Time", "14m"]],
    listTitle: "Restaurant",
    status: "● Live Sync",
    rows: [
      { tag: "T-12", tagCls: TAG_AMBER, name: "Butter Chicken, Garlic Naan ×4", sub: "Table 12 · KOT #212 · Dine-in", val: "₹1,480", valCls: "text-[#8b2242]", btn: "Settle Bill →", btnCls: PRIMARY, toast: "GST Invoice generated for Table 12 (₹1,480.00)!" },
      { tag: "TKY-07", tagCls: TAG_GREEN, name: "Paneer Tikka Platter", sub: "Takeaway · Direct order · 0% commission", val: "Ready", valCls: "text-emerald-700", btn: "Bump KOT Ready", btnCls: SOFT, toast: "Takeaway #07 marked ready — customer notified on WhatsApp!" },
      { tag: "WAIT", tagCls: TAG_NEUTRAL, name: "Waitlist · Party of 4 (Mehta)", sub: "Quoted 10 min · Notified by WhatsApp", val: "Next", valCls: "text-[#7d6d73]", btn: "Seat Party", btnCls: DARK, toast: "Mehta party seated at Table 09!" },
    ],
    shopBadge: "bg-amber-600",
    shopInitial: "S",
    shop: "Spice Route Kitchen",
    shopStatus: "Table 12 QR",
    pickTitle: "Reserve a Table",
    options: [["Table for 2 · Indoor", "Free"], ["Table for 4 · Window", "₹200 hold"]],
    times: ["7:30 PM", "8:00 PM", "8:30 PM"],
    activeTime: 1,
    depLabel: "Instant KDS Sync · <1s KOT",
    depAmt: "₹200",
    bookBtn: "Reserve Table →",
    bookToast: "Table for 4 reserved @ 8:00 PM — confirmation sent on WhatsApp!",
  },
  {
    label: "Website Management",
    tab: "Recording Studio",
    badge: "bg-[#8b2242]",
    kpis: [["Direct Web Slots", "82%"], ["Room Advances", "₹29,500"], ["Booking Conv", "6.9%"]],
    listTitle: "Recording Studio",
    status: "● GST POS Synced",
    rows: [
      { tag: "BOOTH-A", tagCls: TAG_ROSE, name: "Acoustic Vocal Booth A", sub: "5:00–7:00 PM · +Mic Rig · GST Bill #ST-418", val: "UPI Adv Paid", valCls: "text-emerald-700", btn: "Check In & Print GST", btnCls: PRIMARY, toast: "Booth A checked in & GST invoice queued on POS!" },
      { tag: "MIX-1", tagCls: TAG_NEUTRAL, name: "Mixing & Mastering Suite", sub: "Engineer on shift · ₹1,500/hr", val: "8 PM Open", valCls: "text-[#7d6d73]", btn: "Publish Slot Live", btnCls: SOFT, toast: "Published 8 PM Mixing Suite slot to soundstage.arenaos.in!" },
      { tag: "WEB", tagCls: TAG_GREEN, name: "soundstage.arenaos.in", sub: "Custom domain · 18% CGST/SGST Ready", val: "0% Fee", valCls: "text-emerald-700", btn: "View Site", btnCls: DARK, toast: "Studio website live on soundstage.arenaos.in — 0% commission on every booking!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "S",
    shop: "SoundStage Recording Co.",
    shopStatus: "0% Markup",
    pickTitle: "Pick Room & Slot",
    options: [["Vocal Booth A", "₹1,100/hr"], ["Mixing Suite", "₹1,500/hr"]],
    times: ["5:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Direct UPI · Zero Aggregator Fee",
    depAmt: "₹1,100",
    bookBtn: "Pay Deposit & Lock Room →",
    bookToast: "Studio session booked on your custom website with 0% commission!",
  },
  {
    label: "Billing & Payments",
    tab: "Podcast Studio",
    badge: "bg-emerald-700",
    kpis: [["Hours Booked", "38 hrs"], ["Add-on Revenue", "₹18,400"], ["Repeat Clients", "64%"]],
    listTitle: "Podcast Studio",
    status: "● Live Sync",
    rows: [
      { tag: "POD-1", tagCls: TAG_GREEN, name: "The Growth Show", sub: "2 mics + camera · 3 hr video package", val: "01:12:30", valCls: "text-[#8b2242]", live: 'up', btn: "Checkout · ₹3,600", btnCls: PRIMARY, toast: "GST bill for The Growth Show (₹3,600.00) sent via WhatsApp!" },
      { tag: "UPI", tagCls: TAG_ROSE, name: "UPI Advance", sub: "₹1,500 paid · Balance at checkout", val: "-₹1,500", valCls: "text-emerald-700", btn: "Split Balance", btnCls: SOFT, toast: "Balance UPI link sent to the client!" },
      { tag: "EDIT", tagCls: TAG_NEUTRAL, name: "Edit & Reels Add-on", sub: "₹800 · Same-day delivery", val: "Add-on", valCls: "text-[#7d6d73]", btn: "Add to Bill", btnCls: DARK, toast: "Edit & Reels add-on added to the bill!" },
    ],
    shopBadge: "bg-emerald-700",
    shopInitial: "E",
    shop: "Echo Podcast Studio",
    shopStatus: "GST Ready",
    pickTitle: "Pick Set & Time",
    options: [["2-Mic Audio Set", "₹900/hr"], ["Video Set (3 cams)", "₹1,400/hr"]],
    times: ["4:00 PM", "6:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Advance via UPI",
    depAmt: "₹1,500",
    bookBtn: "Pay Advance & Reserve →",
    bookToast: "Video Set reserved @ 6 PM! Advance ₹1,500 received via UPI.",
  },
  {
    label: "Employee Management",
    tab: "Dance Studio",
    badge: "bg-[#8b2242]",
    kpis: [["Instructors On Shift", "5 / 6"], ["Hall Occupancy", "78%"], ["Active Members", "142"]],
    listTitle: "Dance Studio",
    status: "● Live Sync",
    rows: [
      { tag: "NS", tagCls: TAG_ROSE, name: "Nisha Sen · Bollywood Instructor", sub: "Hall B · 6:00–7:00 PM · 18 of 20 enrolled", val: "18 / 20", valCls: "text-[#8b2242]", btn: "Mark Attendance", btnCls: PRIMARY, toast: "Attendance marked for Nisha's 6 PM Bollywood batch!" },
      { tag: "KD", tagCls: TAG_GREEN, name: "Karan D'Souza · Hip-Hop Instructor", sub: "PIN Clocked-In 5:45 PM · Hall A", val: "On shift", valCls: "text-emerald-700", btn: "Assign Walk-in", btnCls: DARK, toast: "Trial class booked with Karan in Hall A!" },
      { tag: "PAY", tagCls: TAG_NEUTRAL, name: "Attendance & Per-class Payout", sub: "PIN Clock-Ins & Monthly Instructor Payout", val: "This month", valCls: "text-[#7d6d73]", btn: "Run Payroll", btnCls: SOFT, toast: "Instructor payroll & attendance sheet exported!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "R",
    shop: "Rhythm Dance Studio",
    shopStatus: "Pick Class",
    pickTitle: "Pick Class & Slot",
    options: [["Bollywood Batch", "₹600/class"], ["Hip-Hop Batch", "₹700/class"]],
    times: ["5:30 PM", "6:00 PM", "7:30 PM"],
    activeTime: 1,
    depLabel: "Zero Over-Booked Halls",
    depAmt: "Live Roster",
    bookBtn: "Confirm Class Slot →",
    bookToast: "Bollywood batch booked @ 6:00 PM with Nisha Sen!",
  },
  {
    label: "Dashboard & Reports",
    tab: "VR Centre",
    badge: "bg-[#8b2242]",
    kpis: [["Headsets Live", "9 / 12"], ["Sessions Today", "46"], ["Revenue Today", "₹38,200"]],
    listTitle: "VR Centre",
    status: "● Live Sync",
    rows: [
      { tag: "VR-A", tagCls: TAG_ROSE, name: "Rohan Iyer", sub: "Beat Saber · Solo Headset · ₹350/hr", val: "00:42:10", valCls: "text-[#8b2242]", live: 'down', btn: "Checkout · ₹350", btnCls: PRIMARY, toast: "GST Invoice generated for Rohan Iyer (₹350.00)!" },
      { tag: "ARENA", tagCls: "bg-[#faf5ff] text-[#6f1a34] border-[#e6d3d8]", name: "Group of 4 · Multiplayer Arena", sub: "Zombie Survival · ₹500 Deposit Paid", val: "00:18:25", valCls: "text-emerald-700", live: 'up', btn: "+ Add Snacks", btnCls: SOFT, toast: "Added 4× Nachos & Cold Drinks to the Arena tab!" },
      { tag: "RPT", tagCls: TAG_NEUTRAL, name: "Peak Hours Report", sub: "7–9 PM busiest · Headsets 100% booked", val: "Today", valCls: "text-[#7d6d73]", btn: "Open Report", btnCls: DARK, toast: "Peak hours report opened!" },
    ],
    shopBadge: "bg-[#8b2242]",
    shopInitial: "N",
    shop: "Nova VR Centre",
    shopStatus: "Open",
    pickTitle: "Pick Headset & Slot",
    options: [["Solo Headset", "₹350/hr"], ["Group Arena (4)", "₹1,200/hr"]],
    times: ["6:00 PM", "7:00 PM", "8:00 PM"],
    activeTime: 1,
    depLabel: "Advance via UPI",
    depAmt: "₹200",
    bookBtn: "Book & Pay Deposit →",
    bookToast: "Group Arena reserved @ 7 PM! Advance ₹200 received via UPI.",
  },
]
