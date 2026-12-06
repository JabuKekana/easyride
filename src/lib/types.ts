export type JobType = 'RIDE' | 'PARCEL'
export type JobStatus = 'REQUESTED' | 'ACCEPTED' | 'ARRIVED' | 'COMPLETED' | 'CANCELLED'

export interface Job {
  id: string
  reference: string
  job_type: JobType
  status: JobStatus
  payment_method: 'CASH' | 'ONLINE'
  payment_status?: 'NOT_REQUIRED' | 'PENDING_PAYMENT' | 'PAID' | 'FAILED' | 'REFUNDED'
  processing_fee_cents?: number
  platform_commission_cents?: number
  driver_net_cents?: number
  pf_payment_id?: string | null
  paid_at?: string | null
  rider_name: string
  rider_phone?: string
  pickup_lat: number
  pickup_lng: number
  pickup_place_name?: string | null
  pickup_note?: string | null
  dropoff_lat: number
  dropoff_lng: number
  dropoff_place_name?: string | null
  dropoff_note?: string | null
  distance_km?: number | null
  estimated_fare_zar: number
  eta_minutes?: number | null
  parcel_receiver_name?: string | null
  parcel_note?: string | null
  driver_name?: string | null
  driver_business_name?: string | null
  driver_phone?: string | null
  vehicle_make_color?: string | null
  plate_number?: string | null
  created_at: string
  accepted_at?: string | null
  arrived_at?: string | null
  completed_at?: string | null
}

export interface Driver {
  id: string
  full_name: string
  business_name?: string | null
  phone: string
  vehicle_make_color: string
  plate_number: string
  is_verified: number
  is_online: number
  active_job_id?: string | null
  status: 'ACTIVE' | 'SUSPENDED'
  service_fee_owed_cents: number
  payout_owed_cents: number
  oldest_unpaid_fee_at?: string | null
  terms_accepted_at?: string | null
  terms_version?: string | null
  created_at: string
}

export interface JobMessage {
  id: string
  sender_role: 'RIDER' | 'DRIVER'
  message: string
  created_at: string
}

export interface TripSession {
  id: string
  token: string
  reference: string
  phone: string
}

export interface PlaceSelection {
  lat: number
  lng: number
  label: string
  accuracy?: number
}

export interface BookingDraft {
  jobType: JobType
  riderName: string
  riderPhone: string
  pickup: PlaceSelection | null
  pickupNote: string
  dropoff: PlaceSelection | null
  dropoffNote: string
  receiverName: string
  receiverPhone: string
  parcelNote: string
  paymentMethod: 'CASH' | 'ONLINE'
}

export interface LedgerEntry {
  id: string
  job_id?: string | null
  entry_type: 'CASH_COMMISSION_OWED' | 'ONLINE_PAYOUT_EARNED' | 'SERVICE_FEE_PAID' | 'PAYOUT_SETTLED'
  trip_amount_cents: number
  service_fee_cents: number
  driver_net_cents: number
  reference: string
  created_at: string
}

export interface PayfastCheckout {
  process_url: string
  fields: Record<string, string>
}

export interface DashboardResponse {
  driver: Driver
  requests: Job[]
  active_job: Job | null
  history: Array<Pick<Job, 'id' | 'reference' | 'job_type' | 'status' | 'estimated_fare_zar' | 'payment_method' | 'processing_fee_cents' | 'platform_commission_cents' | 'driver_net_cents' | 'completed_at'> & { is_flagged: number }>
  ledger: LedgerEntry[]
}

