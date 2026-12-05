import { nanoid } from "nanoid";

/** ID の接頭辞(例: tke_abc123) */
const PREFIXES = {
  audit: "aud",
  ticketEvent: "tke",
  ticketHall: "thl",
  ticketSeat: "tse",
  ticketPerformance: "tpf",
  ticketPhase: "tph",
  ticketPhaseType: "tpt",
  ticketPerformanceSeat: "tps",
  ticketWaitingEntry: "twt",
  ticketOrder: "tor",
  ticketPhaseCategory: "tpc",
  ticketReservation: "trs",
  ticketTicket: "tkt",
  ticketEmailVerification: "tev",
  ticketMailLog: "tml",
  ticketAttempt: "tat",
  ticketEventStat: "tst",
  ticketGateStaff: "tgs",
  ticketSeatLabel: "tsl",
  ticketPaymentNotice: "tpn",
  ticketOrderNote: "ton",
} as const;

export function newId(kind: keyof typeof PREFIXES) {
  return `${PREFIXES[kind]}_${nanoid()}`;
}
