export type Lang = 'ar' | 'fi' | 'en'

export interface Hours { o: string; c: string; x: boolean }

export interface Service {
  id: string
  ar: string
  fi: string
  en: string
  minutes: number
  price: number
}

export interface PublicBarber { id: string; name: string; on_duty: boolean }

export interface PublicSalon {
  name: string
  address: string
  city: string
  phone: string
  instagram: string
  welcome: string
  logo: string
  hours: Hours[]
  booking_mode: 'open' | 'shop' | 'limit'
  remote_limit: number
  book_days: number
  timezone: string
  today: string
  services: Service[]
  barbers: PublicBarber[]
  plans: PublicPlan[]
}

export interface PublicPlan { id: string; ar: string; fi: string; en: string; period: 'month' | 'year'; visits: number | null; price: number; services: string[] }

export interface SubState { valid: boolean; used: number; limit: number | null; remaining: number | null; used_today: boolean; window_start: string; window_end: string }

export interface MySub extends SubState {
  code: string; name: string; start_date: string; end_date: string; status: 'active' | 'cancelled'
  plan: { ar: string; fi: string; en: string; period: 'month' | 'year'; visits: number | null }
}

export interface PlanRow {
  id: string; name_ar: string; name_fi: string; name_en: string; period: 'month' | 'year'
  visits_per_month: number | null; price: number; service_ids: string[]; active: boolean; sort: number
}

export interface SubRow {
  id: string; plan_id: string; code: string; token: string; customer_name: string; phone: string | null
  start_date: string; end_date: string; price: number; pay: 'card' | 'cash'; status: 'active' | 'cancelled'; sold_by: string | null; created_at: string
}

export interface QueueWaiting { num: number; minutes: number; barber: string | null; source: string }

export interface QueueBarber {
  id: string
  name: string
  on_duty: boolean
  speed: number
  num: number | null
  minutes: number | null
  started_at: string | null
}

export interface PublicQueue { now: string; waiting: QueueWaiting[]; barbers: QueueBarber[] }

export type TicketStatus = 'waiting' | 'serving' | 'done' | 'noshow' | 'cancelled'

export interface Visit {
  appointment: {
    day: string
    time: string
    status: 'booked' | 'queued' | 'cancelled'
    name: string
    service: string
    barber: string
  } | null
  ticket: {
    num: number
    status: TicketStatus
    name: string
    service: string
    barber_pref: string | null
    source: string
    served_by: string | null
    ahead: number
  } | null
}

/* staff side (rows as returned by the tables, filtered by row level security) */
export interface SalonRow {
  name: string
  owner_name: string
  address: string
  city: string
  phone: string
  email: string
  instagram: string
  welcome: string
  logo: string
  timezone: string
  hours: Hours[]
  booking_mode: 'open' | 'shop' | 'limit'
  remote_limit: number
  auto_call: boolean
  book_days: number
}

export interface ServiceRow {
  id: string
  name_ar: string
  name_fi: string
  name_en: string
  minutes: number
  price: number
  active: boolean
  sort: number
}

export type PayModel = 'pct' | 'rent' | 'owner'

export interface BarberRow {
  id: string
  name: string
  user_id: string | null
  pay_model: PayModel
  pct: number
  rent: number
  active: boolean
  on_duty: boolean
  current_ticket: string | null
  speed: number
  sort: number
}

export interface TicketRow {
  id: string
  day: string
  num: number
  pos: number
  customer_name: string
  phone: string | null
  service_id: string
  minutes: number
  barber_pref: string | null
  source: 'shop' | 'remote' | 'appt' | 'staff'
  status: TicketStatus
  lang: Lang
  started_at: string | null
  ended_at: string | null
  served_by: string | null
  pay: 'card' | 'cash' | 'sub' | null
  price: number | null
  sub_id: string | null
}

export interface AppointmentRow {
  id: string
  day: string
  start_time: string
  minutes: number
  service_id: string
  barber_id: string
  customer_name: string
  phone: string | null
  lang: Lang
  status: 'booked' | 'queued' | 'cancelled'
}

export interface StaffMe { owner: boolean; barber: string | null; email: string | null }
