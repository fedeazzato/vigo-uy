export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      car_activation_flags: {
        Row: {
          car_hash: string
          device_id: string
          first_flagged_at: string
          id: number
          kind: string
          last_flagged_at: string
          prev_hash: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
        }
        ComputedFields: never
        Insert: {
          car_hash: string
          device_id: string
          first_flagged_at?: string
          id?: never
          kind: string
          last_flagged_at?: string
          prev_hash?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Update: {
          car_hash?: string
          device_id?: string
          first_flagged_at?: string
          id?: never
          kind?: string
          last_flagged_at?: string
          prev_hash?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "car_activation_flags_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      car_battery_samples: {
        Row: {
          capacity_kwh: number | null
          client_id: string
          device_id: string | null
          end_soc: number
          ended_at: string
          energy_kwh: number
          id: string
          odometer_km: number | null
          received_at: string
          start_soc: number
          started_at: string
          temp_c: number | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          capacity_kwh?: never
          client_id: string
          device_id?: string | null
          end_soc: number
          ended_at: string
          energy_kwh: number
          id?: string
          odometer_km?: number | null
          received_at?: string
          start_soc: number
          started_at: string
          temp_c?: number | null
          vehicle_id: string
        }
        Update: {
          capacity_kwh?: never
          client_id?: string
          device_id?: string | null
          end_soc?: number
          ended_at?: string
          energy_kwh?: number
          id?: string
          odometer_km?: number | null
          received_at?: string
          start_soc?: number
          started_at?: string
          temp_c?: number | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_battery_samples_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_battery_samples_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_battery_samples_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_beta_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          requested_by: string | null
          status: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          requested_by?: string | null
          status?: string
          vehicle_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          requested_by?: string | null
          status?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_beta_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_beta_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_charge_drafts: {
        Row: {
          avg_kw: number | null
          charging_min: number | null
          client_id: string
          device_id: string | null
          distance_m: number
          end_reason: string | null
          end_soc: number | null
          ended_at: string
          energy_kwh: number | null
          id: string
          max_kw: number | null
          received_at: string
          report_id: string | null
          result: string
          start_soc: number | null
          started_at: string
          station_id: string
          status: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          avg_kw?: number | null
          charging_min?: number | null
          client_id: string
          device_id?: string | null
          distance_m: number
          end_reason?: string | null
          end_soc?: number | null
          ended_at: string
          energy_kwh?: number | null
          id?: string
          max_kw?: number | null
          received_at?: string
          report_id?: string | null
          result: string
          start_soc?: number | null
          started_at: string
          station_id: string
          status?: string
          vehicle_id: string
        }
        Update: {
          avg_kw?: number | null
          charging_min?: number | null
          client_id?: string
          device_id?: string | null
          distance_m?: number
          end_reason?: string | null
          end_soc?: number | null
          ended_at?: string
          energy_kwh?: number | null
          id?: string
          max_kw?: number | null
          received_at?: string
          report_id?: string | null
          result?: string
          start_soc?: number | null
          started_at?: string
          station_id?: string
          status?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_charge_drafts_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_charge_drafts_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "station_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_charge_drafts_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "charging_stations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_charge_drafts_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_charge_drafts_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_data_manifests: {
        Row: {
          channel: string
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          is_kill: boolean
          manifest: string
          note: string | null
          rollout_percent: number
          rollout_salt: string
          serial: number
          signature: string
          withdrawn_at: string | null
          withdrawn_by: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          is_kill: boolean
          manifest: string
          note?: string | null
          rollout_percent: number
          rollout_salt: string
          serial: number
          signature: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          is_kill?: boolean
          manifest?: string
          note?: string | null
          rollout_percent?: number
          rollout_salt?: string
          serial?: number
          signature?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Relationships: []
      }
      car_data_status: {
        Row: {
          checked_at: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          vehicle_id: string
        }
        Update: {
          checked_at?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_data_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_data_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_devices: {
        Row: {
          act_car_hash: string | null
          act_seen_at: string | null
          app_version: string | null
          car_id: string
          created_at: string
          created_by: string | null
          disconnect_reported_at: string | null
          id: string
          last_request_ts: number
          last_seen_at: string | null
          left_car_hash: string | null
          license_ack_day: number | null
          license_calls: number
          license_link: string | null
          license_ts: number | null
          license_window_at: string | null
          name: string
          poll_window_count: number
          poll_window_started_at: string | null
          public_key: string
          reported_at: string | null
          reported_color: string | null
          reported_color_index: number | null
          reported_model: string | null
          reported_trim: number | null
          revoked_at: string | null
          revoked_by: string | null
          vehicle_id: string
          window_count: number
          window_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          act_car_hash?: string | null
          act_seen_at?: string | null
          app_version?: string | null
          car_id: string
          created_at?: string
          created_by?: string | null
          disconnect_reported_at?: string | null
          id?: string
          last_request_ts?: number
          last_seen_at?: string | null
          left_car_hash?: string | null
          license_ack_day?: number | null
          license_calls?: number
          license_link?: string | null
          license_ts?: number | null
          license_window_at?: string | null
          name: string
          poll_window_count?: number
          poll_window_started_at?: string | null
          public_key: string
          reported_at?: string | null
          reported_color?: string | null
          reported_color_index?: number | null
          reported_model?: string | null
          reported_trim?: number | null
          revoked_at?: string | null
          revoked_by?: string | null
          vehicle_id: string
          window_count?: number
          window_started_at?: string | null
        }
        Update: {
          act_car_hash?: string | null
          act_seen_at?: string | null
          app_version?: string | null
          car_id?: string
          created_at?: string
          created_by?: string | null
          disconnect_reported_at?: string | null
          id?: string
          last_request_ts?: number
          last_seen_at?: string | null
          left_car_hash?: string | null
          license_ack_day?: number | null
          license_calls?: number
          license_link?: string | null
          license_ts?: number | null
          license_window_at?: string | null
          name?: string
          poll_window_count?: number
          poll_window_started_at?: string | null
          public_key?: string
          reported_at?: string | null
          reported_color?: string | null
          reported_color_index?: number | null
          reported_model?: string | null
          reported_trim?: number | null
          revoked_at?: string | null
          revoked_by?: string | null
          vehicle_id?: string
          window_count?: number
          window_started_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "car_devices_car_fkey"
            columns: ["car_id", "vehicle_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id", "vehicle_id"]
          },
          {
            foreignKeyName: "car_devices_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_devices_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_diagnostic_cars: {
        Row: {
          car_hash: string
          diagnostic_id: string
        }
        ComputedFields: never
        Insert: {
          car_hash: string
          diagnostic_id: string
        }
        Update: {
          car_hash?: string
          diagnostic_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_diagnostic_cars_diagnostic_id_fkey"
            columns: ["diagnostic_id"]
            isOneToOne: true
            referencedRelation: "car_diagnostics"
            referencedColumns: ["id"]
          },
        ]
      }
      car_diagnostic_issue_closures: {
        Row: {
          issue_number: number
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          issue_number: number
          queued_at?: string
        }
        Update: {
          issue_number?: number
          queued_at?: string
        }
        Relationships: []
      }
      car_diagnostic_parts: {
        Row: {
          data: string
          diagnostic_id: string
          part: number
        }
        ComputedFields: never
        Insert: {
          data: string
          diagnostic_id: string
          part: number
        }
        Update: {
          data?: string
          diagnostic_id?: string
          part?: number
        }
        Relationships: [
          {
            foreignKeyName: "car_diagnostic_parts_diagnostic_id_fkey"
            columns: ["diagnostic_id"]
            isOneToOne: false
            referencedRelation: "car_diagnostics"
            referencedColumns: ["id"]
          },
        ]
      }
      car_diagnostics: {
        Row: {
          apps: NonNullable<Json>
          complete: boolean
          completed_at: string | null
          created_at: string
          device_id: string | null
          id: string
          issue_claimed_at: string | null
          issue_number: number | null
          note: string
          parts: number
          received: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          apps?: NonNullable<Json>
          complete?: boolean
          completed_at?: string | null
          created_at?: string
          device_id?: string | null
          id: string
          issue_claimed_at?: string | null
          issue_number?: number | null
          note?: string
          parts: number
          received?: number
          vehicle_id: string
        }
        Update: {
          apps?: NonNullable<Json>
          complete?: boolean
          completed_at?: string | null
          created_at?: string
          device_id?: string | null
          id?: string
          issue_claimed_at?: string | null
          issue_number?: number | null
          note?: string
          parts?: number
          received?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_diagnostics_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_diagnostics_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_diagnostics_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_drive_samples: {
        Row: {
          avg_speed_kmh: number | null
          brake_events: number | null
          client_id: string
          climate_pct: number | null
          dense_km: number | null
          device_id: string | null
          distance_km: number
          ended_at: string
          energy_kwh: number | null
          fast_pct: number | null
          hard_accels: number | null
          hard_brakes: number | null
          id: string
          pack_wh: number | null
          received_at: string
          regen_kwh: number | null
          regen_pct: number | null
          started_at: string
          temp_c: number | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          avg_speed_kmh?: number | null
          brake_events?: number | null
          client_id: string
          climate_pct?: number | null
          dense_km?: number | null
          device_id?: string | null
          distance_km: number
          ended_at: string
          energy_kwh?: number | null
          fast_pct?: number | null
          hard_accels?: number | null
          hard_brakes?: number | null
          id?: string
          pack_wh?: number | null
          received_at?: string
          regen_kwh?: number | null
          regen_pct?: number | null
          started_at: string
          temp_c?: number | null
          vehicle_id: string
        }
        Update: {
          avg_speed_kmh?: number | null
          brake_events?: number | null
          client_id?: string
          climate_pct?: number | null
          dense_km?: number | null
          device_id?: string | null
          distance_km?: number
          ended_at?: string
          energy_kwh?: number | null
          fast_pct?: number | null
          hard_accels?: number | null
          hard_brakes?: number | null
          id?: string
          pack_wh?: number | null
          received_at?: string
          regen_kwh?: number | null
          regen_pct?: number | null
          started_at?: string
          temp_c?: number | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_drive_samples_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_drive_samples_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_drive_samples_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_fault_events: {
        Row: {
          client_id: string
          code: string
          device_id: string | null
          id: string
          observed_at: string
          odometer_km: number | null
          received_at: string
          source: string
          value: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          code: string
          device_id?: string | null
          id?: string
          observed_at: string
          odometer_km?: number | null
          received_at?: string
          source: string
          value: number
          vehicle_id: string
        }
        Update: {
          client_id?: string
          code?: string
          device_id?: string | null
          id?: string
          observed_at?: string
          odometer_km?: number | null
          received_at?: string
          source?: string
          value?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_fault_events_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_fault_events_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_fault_events_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_guest_requests: {
        Row: {
          car_id: string
          created_at: string
          created_by: string | null
          device_id: string | null
          expires_at: string | null
          finished_at: string | null
          id: string
          result_code: string | null
          sent_at: string | null
          state: string
          vehicle_id: string
          want: string
        }
        ComputedFields: never
        Insert: {
          car_id: string
          created_at?: string
          created_by?: string | null
          device_id?: string | null
          expires_at?: string | null
          finished_at?: string | null
          id?: string
          result_code?: string | null
          sent_at?: string | null
          state?: string
          vehicle_id: string
          want: string
        }
        Update: {
          car_id?: string
          created_at?: string
          created_by?: string | null
          device_id?: string | null
          expires_at?: string | null
          finished_at?: string | null
          id?: string
          result_code?: string | null
          sent_at?: string | null
          state?: string
          vehicle_id?: string
          want?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_guest_requests_car_fkey"
            columns: ["car_id", "vehicle_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id", "vehicle_id"]
          },
          {
            foreignKeyName: "car_guest_requests_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_guest_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_guest_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_guest_state: {
        Row: {
          device_id: string | null
          reported_at: string
          since: string | null
          state: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          device_id?: string | null
          reported_at?: string
          since?: string | null
          state: string
          vehicle_id: string
        }
        Update: {
          device_id?: string | null
          reported_at?: string
          since?: string | null
          state?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_guest_state_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_guest_state_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_guest_state_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_handovers: {
        Row: {
          car_hashes: string[]
          data_deleted: boolean
          id: string
          released_at: string
          released_by: string | null
          screens: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          car_hashes?: string[]
          data_deleted?: boolean
          id?: string
          released_at?: string
          released_by?: string | null
          screens: number
          vehicle_id: string
        }
        Update: {
          car_hashes?: string[]
          data_deleted?: boolean
          id?: string
          released_at?: string
          released_by?: string | null
          screens?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_handovers_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_handovers_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_link_consents: {
        Row: {
          car_hash: string
          created_at: string
          device_id: string | null
          expires_at: string
          used_at: string | null
          user_id: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          car_hash: string
          created_at?: string
          device_id?: string | null
          expires_at: string
          used_at?: string | null
          user_id: string
          vehicle_id: string
        }
        Update: {
          car_hash?: string
          created_at?: string
          device_id?: string | null
          expires_at?: string
          used_at?: string | null
          user_id?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_link_consents_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_link_consents_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_link_consents_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_location: {
        Row: {
          acc_m: number | null
          device_id: string | null
          kind: string | null
          lat: number | null
          lon: number | null
          mode: string
          observed_at: string | null
          received_at: string | null
          updated_at: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          acc_m?: number | null
          device_id?: string | null
          kind?: string | null
          lat?: number | null
          lon?: number | null
          mode: string
          observed_at?: string | null
          received_at?: string | null
          updated_at?: string
          vehicle_id: string
        }
        Update: {
          acc_m?: number | null
          device_id?: string | null
          kind?: string | null
          lat?: number | null
          lon?: number | null
          mode?: string
          observed_at?: string | null
          received_at?: string | null
          updated_at?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_location_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_location_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_location_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_odometer_log: {
        Row: {
          anomaly: boolean
          day: string
          odometer_km: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          anomaly?: boolean
          day: string
          odometer_km: number
          vehicle_id: string
        }
        Update: {
          anomaly?: boolean
          day?: string
          odometer_km?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_odometer_log_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_odometer_log_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_orders: {
        Row: {
          args: NonNullable<Json>
          car_id: string
          created_at: string
          created_by: string | null
          device_id: string | null
          expires_at: string
          finished_at: string | null
          id: string
          kind: string
          result_code: string | null
          result_text: string | null
          state: string
          taken_at: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          args?: NonNullable<Json>
          car_id: string
          created_at?: string
          created_by?: string | null
          device_id?: string | null
          expires_at?: string
          finished_at?: string | null
          id?: string
          kind: string
          result_code?: string | null
          result_text?: string | null
          state?: string
          taken_at?: string | null
          vehicle_id: string
        }
        Update: {
          args?: NonNullable<Json>
          car_id?: string
          created_at?: string
          created_by?: string | null
          device_id?: string | null
          expires_at?: string
          finished_at?: string | null
          id?: string
          kind?: string
          result_code?: string | null
          result_text?: string | null
          state?: string
          taken_at?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_orders_car_fkey"
            columns: ["car_id", "vehicle_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id", "vehicle_id"]
          },
          {
            foreignKeyName: "car_orders_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_orders_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_orders_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_pairing_attempts: {
        Row: {
          attempted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          user_id: string
        }
        Update: {
          attempted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      car_pairing_requests: {
        Row: {
          act_car_hash: string | null
          claimed_at: string | null
          claimed_by: string | null
          code: string
          created_at: string
          device_id: string | null
          device_name: string
          expires_at: string
          public_key: string
          vehicle_id: string | null
        }
        ComputedFields: never
        Insert: {
          act_car_hash?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          code: string
          created_at?: string
          device_id?: string | null
          device_name: string
          expires_at: string
          public_key: string
          vehicle_id?: string | null
        }
        Update: {
          act_car_hash?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          code?: string
          created_at?: string
          device_id?: string | null
          device_name?: string
          expires_at?: string
          public_key?: string
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "car_pairing_requests_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_pairing_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_pairing_requests_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_parking_spots: {
        Row: {
          acc_m: number | null
          id: number
          lat: number
          lon: number
          observed_at: string
          received_at: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          acc_m?: number | null
          id?: never
          lat: number
          lon: number
          observed_at: string
          received_at?: string
          vehicle_id: string
        }
        Update: {
          acc_m?: number | null
          id?: never
          lat?: number
          lon?: number
          observed_at?: string
          received_at?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_parking_spots_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_parking_spots_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_pin_requests: {
        Row: {
          answer: string | null
          code_hash: string
          device_id: string
          expires_at: string
          last_ts: number
          nonce: string
          polls: number
          requests: number
          window_at: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          code_hash: string
          device_id: string
          expires_at: string
          last_ts: number
          nonce: string
          polls?: number
          requests?: number
          window_at: string
        }
        Update: {
          answer?: string | null
          code_hash?: string
          device_id?: string
          expires_at?: string
          last_ts?: number
          nonce?: string
          polls?: number
          requests?: number
          window_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_pin_requests_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: true
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      car_release_publishers: {
        Row: {
          added_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          user_id: string
        }
        Update: {
          added_at?: string
          user_id?: string
        }
        Relationships: []
      }
      car_releases: {
        Row: {
          after_serial: number | null
          channel: string
          created_at: string
          created_by: string | null
          download_base: string
          expires_at: string
          id: string
          is_kill: boolean
          manifest: string
          note: string | null
          rollout_cap: number | null
          rollout_percent: number
          rollout_salt: string
          serial: number
          signature: string
          withdrawn_at: string | null
          withdrawn_by: string | null
        }
        ComputedFields: never
        Insert: {
          after_serial?: number | null
          channel: string
          created_at?: string
          created_by?: string | null
          download_base: string
          expires_at: string
          id?: string
          is_kill: boolean
          manifest: string
          note?: string | null
          rollout_cap?: number | null
          rollout_percent: number
          rollout_salt: string
          serial: number
          signature: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Update: {
          after_serial?: number | null
          channel?: string
          created_at?: string
          created_by?: string | null
          download_base?: string
          expires_at?: string
          id?: string
          is_kill?: boolean
          manifest?: string
          note?: string | null
          rollout_cap?: number | null
          rollout_percent?: number
          rollout_salt?: string
          serial?: number
          signature?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
        }
        Relationships: []
      }
      car_status: {
        Row: {
          charge_end_reason: string | null
          charging: boolean | null
          device_id: string | null
          event: string
          fw_version: string | null
          limit_pct: number | null
          observed_at: string
          odometer_km: number | null
          plugged: boolean | null
          range_cycle: string | null
          range_km: number | null
          received_at: string
          remain_charge_min: number | null
          remote_on: boolean | null
          soc: number | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          charge_end_reason?: string | null
          charging?: boolean | null
          device_id?: string | null
          event: string
          fw_version?: string | null
          limit_pct?: number | null
          observed_at: string
          odometer_km?: number | null
          plugged?: boolean | null
          range_cycle?: string | null
          range_km?: number | null
          received_at?: string
          remain_charge_min?: number | null
          remote_on?: boolean | null
          soc?: number | null
          vehicle_id: string
        }
        Update: {
          charge_end_reason?: string | null
          charging?: boolean | null
          device_id?: string | null
          event?: string
          fw_version?: string | null
          limit_pct?: number | null
          observed_at?: string
          odometer_km?: number | null
          plugged?: boolean | null
          range_cycle?: string | null
          range_km?: number | null
          received_at?: string
          remain_charge_min?: number | null
          remote_on?: boolean | null
          soc?: number | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_status_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_trip_drafts: {
        Row: {
          avg_speed_kmh: number | null
          charges: NonNullable<Json>
          choice: Json | null
          client_id: string
          device_id: string | null
          distance_km: number
          drives: Json | null
          end_soc: number | null
          ended_at: string
          energy_kwh: number | null
          id: string
          received_at: string
          route: NonNullable<Json>
          start_soc: number | null
          started_at: string
          status: string
          trip_count: number
          trip_id: string | null
          used_at: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          avg_speed_kmh?: number | null
          charges?: NonNullable<Json>
          choice?: Json | null
          client_id: string
          device_id?: string | null
          distance_km: number
          drives?: Json | null
          end_soc?: number | null
          ended_at: string
          energy_kwh?: number | null
          id?: string
          received_at?: string
          route?: NonNullable<Json>
          start_soc?: number | null
          started_at: string
          status?: string
          trip_count: number
          trip_id?: string | null
          used_at?: string | null
          vehicle_id: string
        }
        Update: {
          avg_speed_kmh?: number | null
          charges?: NonNullable<Json>
          choice?: Json | null
          client_id?: string
          device_id?: string | null
          distance_km?: number
          drives?: Json | null
          end_soc?: number | null
          ended_at?: string
          energy_kwh?: number | null
          id?: string
          received_at?: string
          route?: NonNullable<Json>
          start_soc?: number | null
          started_at?: string
          status?: string
          trip_count?: number
          trip_id?: string | null
          used_at?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_trip_drafts_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_trip_drafts_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_trip_drafts_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_update_beta: {
        Row: {
          set_at: string
          set_by: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          set_at?: string
          set_by?: string | null
          vehicle_id: string
        }
        Update: {
          set_at?: string
          set_by?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_update_beta_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_update_beta_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      car_update_status: {
        Row: {
          accepts_after: boolean
          applied: number | null
          channel: string
          checked_at: string | null
          device_id: string | null
          firmware: string | null
          installed: NonNullable<Json>
          last_line: string | null
          offered_serial: number | null
          phase: string | null
          reported_at: string | null
          serial: number | null
          updated_at: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          accepts_after?: boolean
          applied?: number | null
          channel?: string
          checked_at?: string | null
          device_id?: string | null
          firmware?: string | null
          installed?: NonNullable<Json>
          last_line?: string | null
          offered_serial?: number | null
          phase?: string | null
          reported_at?: string | null
          serial?: number | null
          updated_at?: string
          vehicle_id: string
        }
        Update: {
          accepts_after?: boolean
          applied?: number | null
          channel?: string
          checked_at?: string | null
          device_id?: string | null
          firmware?: string | null
          installed?: NonNullable<Json>
          last_line?: string | null
          offered_serial?: number | null
          phase?: string | null
          reported_at?: string | null
          serial?: number | null
          updated_at?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_update_status_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_update_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "car_update_status_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      cars: {
        Row: {
          car_hash: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string | null
          released_at: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          car_hash?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string | null
          released_at?: string | null
          vehicle_id: string
        }
        Update: {
          car_hash?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string | null
          released_at?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cars_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "cars_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      charging_networks: {
        Row: {
          country: string
          created_at: string
          instructions: string | null
          name: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          country: string
          created_at?: string
          instructions?: string | null
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          country?: string
          created_at?: string
          instructions?: string | null
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      charging_stations: {
        Row: {
          access_notes: string | null
          address: string | null
          city: string | null
          connector: string
          created_at: string
          current_type: string
          hidden: boolean
          id: string
          lat: number
          lng: number
          max_power_kw: number | null
          name: string
          network: string
          ocm_id: number | null
          ocm_last_synced_at: string | null
          updated_at: string
          user_id: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          access_notes?: string | null
          address?: string | null
          city?: string | null
          connector: string
          created_at?: string
          current_type: string
          hidden?: boolean
          id?: string
          lat: number
          lng: number
          max_power_kw?: number | null
          name: string
          network: string
          ocm_id?: number | null
          ocm_last_synced_at?: string | null
          updated_at?: string
          user_id: string
          verified?: boolean
        }
        Update: {
          access_notes?: string | null
          address?: string | null
          city?: string | null
          connector?: string
          created_at?: string
          current_type?: string
          hidden?: boolean
          id?: string
          lat?: number
          lng?: number
          max_power_kw?: number | null
          name?: string
          network?: string
          ocm_id?: number | null
          ocm_last_synced_at?: string | null
          updated_at?: string
          user_id?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "charging_stations_network_fkey"
            columns: ["network"]
            isOneToOne: false
            referencedRelation: "charging_networks"
            referencedColumns: ["slug"]
          },
        ]
      }
      content_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          part_purchase_id: string | null
          service_entry_id: string | null
          trip_log_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          trip_log_id?: string | null
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          trip_log_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_comments_part_purchase_id_fkey"
            columns: ["part_purchase_id"]
            isOneToOne: false
            referencedRelation: "part_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_comments_service_entry_id_fkey"
            columns: ["service_entry_id"]
            isOneToOne: false
            referencedRelation: "service_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_comments_trip_log_id_fkey"
            columns: ["trip_log_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      content_follows: {
        Row: {
          created_at: string
          id: string
          part_purchase_id: string | null
          service_entry_id: string | null
          station_id: string | null
          trip_log_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          station_id?: string | null
          trip_log_id?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          station_id?: string | null
          trip_log_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_follows_part_purchase_id_fkey"
            columns: ["part_purchase_id"]
            isOneToOne: false
            referencedRelation: "part_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_follows_service_entry_id_fkey"
            columns: ["service_entry_id"]
            isOneToOne: false
            referencedRelation: "service_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_follows_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "charging_stations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_follows_trip_log_id_fkey"
            columns: ["trip_log_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      content_reactions: {
        Row: {
          created_at: string
          id: string
          part_purchase_id: string | null
          service_entry_id: string | null
          trip_log_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          trip_log_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          part_purchase_id?: string | null
          service_entry_id?: string | null
          trip_log_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_reactions_part_purchase_id_fkey"
            columns: ["part_purchase_id"]
            isOneToOne: false
            referencedRelation: "part_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reactions_service_entry_id_fkey"
            columns: ["service_entry_id"]
            isOneToOne: false
            referencedRelation: "service_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reactions_trip_log_id_fkey"
            columns: ["trip_log_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      family_admin_handovers: {
        Row: {
          accepted: boolean | null
          answered_at: string | null
          by_moderator: boolean
          canceled_at: string | null
          created_at: string
          expires_at: string
          from_user: string | null
          id: string
          offered_by: string | null
          reason: string | null
          to_user: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean | null
          answered_at?: string | null
          by_moderator?: boolean
          canceled_at?: string | null
          created_at?: string
          expires_at: string
          from_user?: string | null
          id?: string
          offered_by?: string | null
          reason?: string | null
          to_user: string
          vehicle_id: string
        }
        Update: {
          accepted?: boolean | null
          answered_at?: string | null
          by_moderator?: boolean
          canceled_at?: string | null
          created_at?: string
          expires_at?: string
          from_user?: string | null
          id?: string
          offered_by?: string | null
          reason?: string | null
          to_user?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "family_admin_handovers_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "family_admin_handovers_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      installer_activation_accounts: {
        Row: {
          account_tag: number
          created_at: string
          created_by: string | null
          daily_limit: number
          max_cars: number
          note: string | null
          revoked_at: string | null
          user_id: string
          validity_days: number
        }
        ComputedFields: never
        Insert: {
          account_tag: number
          created_at?: string
          created_by?: string | null
          daily_limit?: number
          max_cars?: number
          note?: string | null
          revoked_at?: string | null
          user_id: string
          validity_days?: number
        }
        Update: {
          account_tag?: number
          created_at?: string
          created_by?: string | null
          daily_limit?: number
          max_cars?: number
          note?: string | null
          revoked_at?: string | null
          user_id?: string
          validity_days?: number
        }
        Relationships: []
      }
      installer_activation_car_events: {
        Row: {
          at: string
          by_user: string | null
          car_hash: string
          event: string
          id: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          by_user?: string | null
          car_hash: string
          event: string
          id?: never
          user_id?: string | null
        }
        Update: {
          at?: string
          by_user?: string | null
          car_hash?: string
          event?: string
          id?: never
          user_id?: string | null
        }
        Relationships: []
      }
      installer_activation_cars: {
        Row: {
          car_hash: string
          first_issued_at: string
          issue_count: number
          last_issued_at: string
          released_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          car_hash: string
          first_issued_at?: string
          issue_count?: number
          last_issued_at?: string
          released_at?: string | null
          user_id: string
        }
        Update: {
          car_hash?: string
          first_issued_at?: string
          issue_count?: number
          last_issued_at?: string
          released_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      installer_activation_issues: {
        Row: {
          account_tag: number
          car_hash: string
          code_ref: string
          created_at: string
          expiry_day: number
          id: number
          issue_day: number
          key_id: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_tag: number
          car_hash: string
          code_ref: string
          created_at?: string
          expiry_day: number
          id?: never
          issue_day: number
          key_id: number
          user_id?: string | null
        }
        Update: {
          account_tag?: number
          car_hash?: string
          code_ref?: string
          created_at?: string
          expiry_day?: number
          id?: never
          issue_day?: number
          key_id?: number
          user_id?: string | null
        }
        Relationships: []
      }
      installer_activation_requests: {
        Row: {
          id: number
          requested_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          requested_at?: string
          user_id: string
        }
        Update: {
          id?: never
          requested_at?: string
          user_id?: string
        }
        Relationships: []
      }
      installer_claim_attempts: {
        Row: {
          attempted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          user_id: string
        }
        Update: {
          attempted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      installer_pair_sources: {
        Row: {
          created_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          source: string
        }
        Update: {
          created_at?: string
          source?: string
        }
        Relationships: []
      }
      installer_report_parts: {
        Row: {
          data: string
          part: number
          report_id: string
        }
        ComputedFields: never
        Insert: {
          data: string
          part: number
          report_id: string
        }
        Update: {
          data?: string
          part?: number
          report_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "installer_report_parts_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "installer_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      installer_report_starts: {
        Row: {
          started_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          started_at?: string
          user_id: string
        }
        Update: {
          started_at?: string
          user_id?: string
        }
        Relationships: []
      }
      installer_reports: {
        Row: {
          bundle: string
          complete: boolean
          completed_at: string | null
          created_at: string
          id: string
          issue_claimed_at: string | null
          issue_number: number | null
          note: string
          ok: boolean
          parts: number
          received: number
          step: string
          user_id: string
          windows: string
        }
        ComputedFields: never
        Insert: {
          bundle?: string
          complete?: boolean
          completed_at?: string | null
          created_at?: string
          id: string
          issue_claimed_at?: string | null
          issue_number?: number | null
          note?: string
          ok?: boolean
          parts: number
          received?: number
          step?: string
          user_id: string
          windows?: string
        }
        Update: {
          bundle?: string
          complete?: boolean
          completed_at?: string | null
          created_at?: string
          id?: string
          issue_claimed_at?: string | null
          issue_number?: number | null
          note?: string
          ok?: boolean
          parts?: number
          received?: number
          step?: string
          user_id?: string
          windows?: string
        }
        Relationships: []
      }
      installer_sign_ins: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          code: string
          created_at: string
          expires_at: string
          revoked_at: string | null
          secret_hash: string
          token_expires_at: string | null
          window_count: number
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          code: string
          created_at?: string
          expires_at?: string
          revoked_at?: string | null
          secret_hash: string
          token_expires_at?: string | null
          window_count?: number
          window_started_at?: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          revoked_at?: string | null
          secret_hash?: string
          token_expires_at?: string | null
          window_count?: number
          window_started_at?: string
        }
        Relationships: []
      }
      insurance_addons: {
        Row: {
          badge_label: string
          checkbox_label: string
          created_at: string
          icon: string
          limit_kind: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          badge_label: string
          checkbox_label: string
          created_at?: string
          icon: string
          limit_kind?: string
          slug: string
          sort_order?: number
        }
        Update: {
          badge_label?: string
          checkbox_label?: string
          created_at?: string
          icon?: string
          limit_kind?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      insurance_providers: {
        Row: {
          created_at: string
          name: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      insurance_quote_addons: {
        Row: {
          addon: string
          limit_count: number | null
          limit_uyu: number | null
          quote_id: string
        }
        ComputedFields: never
        Insert: {
          addon: string
          limit_count?: number | null
          limit_uyu?: number | null
          quote_id: string
        }
        Update: {
          addon?: string
          limit_count?: number | null
          limit_uyu?: number | null
          quote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_quote_addons_addon_fkey"
            columns: ["addon"]
            isOneToOne: false
            referencedRelation: "insurance_addons"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "insurance_quote_addons_quote_id_fkey"
            columns: ["quote_id"]
            isOneToOne: false
            referencedRelation: "insurance_quotes"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_quotes: {
        Row: {
          average_driver_age: number
          cost_per_year_uyu: number | null
          coverage_level: string
          created_at: string
          deductible_uyu: number | null
          driver_count: number
          hidden: boolean
          hire_date: string
          id: string
          is_public: boolean
          notes: string | null
          period_years: number
          provider: string
          total_cost_uyu: number
          user_id: string
          vehicle_id: string | null
          verified: boolean
          zone: string
        }
        ComputedFields: never
        Insert: {
          average_driver_age: number
          cost_per_year_uyu?: never
          coverage_level: string
          created_at?: string
          deductible_uyu?: number | null
          driver_count: number
          hidden?: boolean
          hire_date: string
          id?: string
          is_public?: boolean
          notes?: string | null
          period_years: number
          provider: string
          total_cost_uyu: number
          user_id: string
          vehicle_id?: string | null
          verified?: boolean
          zone: string
        }
        Update: {
          average_driver_age?: number
          cost_per_year_uyu?: never
          coverage_level?: string
          created_at?: string
          deductible_uyu?: number | null
          driver_count?: number
          hidden?: boolean
          hire_date?: string
          id?: string
          is_public?: boolean
          notes?: string | null
          period_years?: number
          provider?: string
          total_cost_uyu?: number
          user_id?: string
          vehicle_id?: string | null
          verified?: boolean
          zone?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_quotes_provider_fkey"
            columns: ["provider"]
            isOneToOne: false
            referencedRelation: "insurance_providers"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "insurance_quotes_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "insurance_quotes_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      join_code_attempts: {
        Row: {
          attempted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          user_id: string
        }
        Update: {
          attempted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      license_events: {
        Row: {
          actor: string | null
          actor_kind: string
          car_hash: string | null
          day: number
          id: number
          kind: string
          license: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          actor_kind: string
          car_hash?: string | null
          day: number
          id?: never
          kind: string
          license: string
        }
        Update: {
          actor?: string | null
          actor_kind?: string
          car_hash?: string | null
          day?: number
          id?: never
          kind?: string
          license?: string
        }
        Relationships: []
      }
      license_notices: {
        Row: {
          confirmed: boolean
          device_id: string
          event: number
          license: string
          nonce: string
        }
        ComputedFields: never
        Insert: {
          confirmed?: boolean
          device_id: string
          event: number
          license: string
          nonce: string
        }
        Update: {
          confirmed?: boolean
          device_id?: string
          event?: number
          license?: string
          nonce?: string
        }
        Relationships: [
          {
            foreignKeyName: "license_notices_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: true
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      license_settings: {
        Row: {
          calls_on: boolean
          codes_day: number | null
          codes_on: boolean
          last_code_day: number | null
          only_row: boolean
        }
        ComputedFields: never
        Insert: {
          calls_on?: boolean
          codes_day?: number | null
          codes_on?: boolean
          last_code_day?: number | null
          only_row?: boolean
        }
        Update: {
          calls_on?: boolean
          codes_day?: number | null
          codes_on?: boolean
          last_code_day?: number | null
          only_row?: boolean
        }
        Relationships: []
      }
      licenses: {
        Row: {
          car_hash: string | null
          claim_at: string | null
          claim_by: string | null
          claim_refused: string | null
          claim_vehicle: string | null
          code_ref: string | null
          created_at: string
          deactivate_at: string | null
          expiry_day: number | null
          holder: string | null
          id: string
          issue_day: number | null
          renewals: number
          state: string
          suspended_at: string | null
          tag: number
          updated_at: string
          vehicle_id: string | null
          license_answer: Json | null
          license_claim_lapsed: boolean | null
          license_deletion_fate: string | null
          license_origin: string | null
          license_received_on: string | null
          license_state: string | null
        }
        ComputedFields:
          | "license_answer"
          | "license_claim_lapsed"
          | "license_deletion_fate"
          | "license_origin"
          | "license_received_on"
          | "license_state"
        Insert: {
          car_hash?: string | null
          claim_at?: string | null
          claim_by?: string | null
          claim_refused?: string | null
          claim_vehicle?: string | null
          code_ref?: string | null
          created_at?: string
          deactivate_at?: string | null
          expiry_day?: number | null
          holder?: string | null
          id?: string
          issue_day?: number | null
          renewals?: number
          state?: string
          suspended_at?: string | null
          tag: number
          updated_at?: string
          vehicle_id?: string | null
        }
        Update: {
          car_hash?: string | null
          claim_at?: string | null
          claim_by?: string | null
          claim_refused?: string | null
          claim_vehicle?: string | null
          code_ref?: string | null
          created_at?: string
          deactivate_at?: string | null
          expiry_day?: number | null
          holder?: string | null
          id?: string
          issue_day?: number | null
          renewals?: number
          state?: string
          suspended_at?: string | null
          tag?: number
          updated_at?: string
          vehicle_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "licenses_claim_vehicle_fkey"
            columns: ["claim_vehicle"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "licenses_claim_vehicle_fkey"
            columns: ["claim_vehicle"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "licenses_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "licenses_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          actor_id: string | null
          car_device_id: string | null
          created_at: string
          id: string
          kind: string
          license_id: string | null
          part_purchase_id: string | null
          read_at: string | null
          service_entry_id: string | null
          station_id: string | null
          title: string
          trip_log_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          car_device_id?: string | null
          created_at?: string
          id?: string
          kind: string
          license_id?: string | null
          part_purchase_id?: string | null
          read_at?: string | null
          service_entry_id?: string | null
          station_id?: string | null
          title: string
          trip_log_id?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          car_device_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          license_id?: string | null
          part_purchase_id?: string | null
          read_at?: string | null
          service_entry_id?: string | null
          station_id?: string | null
          title?: string
          trip_log_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_car_device_id_fkey"
            columns: ["car_device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_part_purchase_id_fkey"
            columns: ["part_purchase_id"]
            isOneToOne: false
            referencedRelation: "part_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_service_entry_id_fkey"
            columns: ["service_entry_id"]
            isOneToOne: false
            referencedRelation: "service_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "charging_stations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_trip_log_id_fkey"
            columns: ["trip_log_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      ocm_rate_counters: {
        Row: {
          bucket: string
          hits: number
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hits?: number
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      ocm_tile_cache: {
        Row: {
          expires_at: string | null
          failed_at: string | null
          fetched_at: string | null
          lease_until: string | null
          payload: Json | null
          station_count: number
          tile_key: string
          truncated: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string | null
          failed_at?: string | null
          fetched_at?: string | null
          lease_until?: string | null
          payload?: Json | null
          station_count?: number
          tile_key: string
          truncated?: boolean
          updated_at?: string
        }
        Update: {
          expires_at?: string | null
          failed_at?: string | null
          fetched_at?: string | null
          lease_until?: string | null
          payload?: Json | null
          station_count?: number
          tile_key?: string
          truncated?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      ocm_upstream_state: {
        Row: {
          blocked_until: string | null
          id: number
          last_error: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_until?: string | null
          id?: number
          last_error?: string | null
          updated_at?: string
        }
        Update: {
          blocked_until?: string | null
          id?: number
          last_error?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      part_purchases: {
        Row: {
          category: string
          city: string | null
          created_at: string
          hidden: boolean
          id: string
          image_url: string | null
          is_public: boolean
          item: string
          link: string | null
          notes: string | null
          odometer_km: number | null
          price_uyu: number
          purchase_date: string
          rating: number | null
          store: string
          user_id: string
          vehicle_id: string | null
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          category: string
          city?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          image_url?: string | null
          is_public?: boolean
          item: string
          link?: string | null
          notes?: string | null
          odometer_km?: number | null
          price_uyu: number
          purchase_date: string
          rating?: number | null
          store: string
          user_id: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Update: {
          category?: string
          city?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          image_url?: string | null
          is_public?: boolean
          item?: string
          link?: string | null
          notes?: string | null
          odometer_km?: number | null
          price_uyu?: number
          purchase_date?: string
          rating?: number | null
          store?: string
          user_id?: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "part_purchases_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "part_purchases_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          banned_at: string | null
          city: string | null
          color: string | null
          created_at: string
          display_name: string
          id: string
          is_moderator: boolean
          model: string | null
        }
        ComputedFields: never
        Insert: {
          banned_at?: string | null
          city?: string | null
          color?: string | null
          created_at?: string
          display_name: string
          id: string
          is_moderator?: boolean
          model?: string | null
        }
        Update: {
          banned_at?: string | null
          city?: string | null
          color?: string | null
          created_at?: string
          display_name?: string
          id?: string
          is_moderator?: boolean
          model?: string | null
        }
        Relationships: []
      }
      route_plans: {
        Row: {
          consumption_kwh_100km: number
          created_at: string
          destination: string
          id: string
          min_arrival_soc: number
          model: string | null
          origin: string
          snapshot: NonNullable<Json>
          start_soc: number
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consumption_kwh_100km: number
          created_at?: string
          destination: string
          id?: string
          min_arrival_soc: number
          model?: string | null
          origin: string
          snapshot?: NonNullable<Json>
          start_soc: number
          title: string
          user_id?: string
        }
        Update: {
          consumption_kwh_100km?: number
          created_at?: string
          destination?: string
          id?: string
          min_arrival_soc?: number
          model?: string | null
          origin?: string
          snapshot?: NonNullable<Json>
          start_soc?: number
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      service_entries: {
        Row: {
          city: string | null
          cost_uyu: number
          created_at: string
          dealer: string
          hidden: boolean
          id: string
          is_public: boolean
          notes: string | null
          odometer_km: number
          service_date: string
          service_type: string
          user_id: string
          vehicle_id: string | null
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          cost_uyu: number
          created_at?: string
          dealer: string
          hidden?: boolean
          id?: string
          is_public?: boolean
          notes?: string | null
          odometer_km: number
          service_date: string
          service_type: string
          user_id: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Update: {
          city?: string | null
          cost_uyu?: number
          created_at?: string
          dealer?: string
          hidden?: boolean
          id?: string
          is_public?: boolean
          notes?: string | null
          odometer_km?: number
          service_date?: string
          service_type?: string
          user_id?: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "service_entries_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "service_entries_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      station_reports: {
        Row: {
          achieved_kw: number | null
          created_at: string
          duration_min: number | null
          energy_kwh: number | null
          from_car: boolean
          id: string
          note: string | null
          station_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          achieved_kw?: number | null
          created_at?: string
          duration_min?: number | null
          energy_kwh?: number | null
          from_car?: boolean
          id?: string
          note?: string | null
          station_id: string
          status: string
          user_id: string
        }
        Update: {
          achieved_kw?: number | null
          created_at?: string
          duration_min?: number | null
          energy_kwh?: number | null
          from_car?: boolean
          id?: string
          note?: string | null
          station_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "station_reports_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "charging_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_hidden_places: {
        Row: {
          active: boolean
          centers: NonNullable<Json>
          created_at: string
          id: string
          km: number
          lat: number
          lng: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          centers: NonNullable<Json>
          created_at?: string
          id?: string
          km: number
          lat: number
          lng: number
          vehicle_id: string
        }
        Update: {
          active?: boolean
          centers?: NonNullable<Json>
          created_at?: string
          id?: string
          km?: number
          lat?: number
          lng?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_hidden_places_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "trip_hidden_places_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_hidden_uses: {
        Row: {
          place_id: string
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          place_id: string
          trip_id: string
        }
        Update: {
          place_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_hidden_uses_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "trip_hidden_places"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_hidden_uses_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_logs: {
        Row: {
          average_speed_kmh: number | null
          charging_stops: NonNullable<Json>
          climate_pct: number | null
          consumption_kwh_100km: number | null
          created_at: string
          destination: string
          distance_approx: boolean
          distance_km: number | null
          drives: Json | null
          ending_charge_percentage: number | null
          hidden: boolean
          id: string
          is_public: boolean
          model: string | null
          notes: string | null
          origin: string
          outside_temp_approx: boolean
          outside_temp_c: number | null
          rating: number | null
          starting_charge_percentage: number | null
          title: string
          trip_date: string
          user_id: string
          vehicle_id: string | null
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          average_speed_kmh?: number | null
          charging_stops?: NonNullable<Json>
          climate_pct?: number | null
          consumption_kwh_100km?: number | null
          created_at?: string
          destination: string
          distance_approx?: boolean
          distance_km?: number | null
          drives?: Json | null
          ending_charge_percentage?: number | null
          hidden?: boolean
          id?: string
          is_public?: boolean
          model?: string | null
          notes?: string | null
          origin: string
          outside_temp_approx?: boolean
          outside_temp_c?: number | null
          rating?: number | null
          starting_charge_percentage?: number | null
          title: string
          trip_date: string
          user_id: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Update: {
          average_speed_kmh?: number | null
          charging_stops?: NonNullable<Json>
          climate_pct?: number | null
          consumption_kwh_100km?: number | null
          created_at?: string
          destination?: string
          distance_approx?: boolean
          distance_km?: number | null
          drives?: Json | null
          ending_charge_percentage?: number | null
          hidden?: boolean
          id?: string
          is_public?: boolean
          model?: string | null
          notes?: string | null
          origin?: string
          outside_temp_approx?: boolean
          outside_temp_c?: number | null
          rating?: number | null
          starting_charge_percentage?: number | null
          title?: string
          trip_date?: string
          user_id?: string
          vehicle_id?: string | null
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "trip_logs_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "trip_logs_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_routes: {
        Row: {
          end_hidden: boolean
          has_gap: boolean
          hidden_stops: number
          lines: NonNullable<Json>
          start_hidden: boolean
          trip_id: string
        }
        ComputedFields: never
        Insert: {
          end_hidden?: boolean
          has_gap?: boolean
          hidden_stops?: number
          lines?: NonNullable<Json>
          start_hidden?: boolean
          trip_id: string
        }
        Update: {
          end_hidden?: boolean
          has_gap?: boolean
          hidden_stops?: number
          lines?: NonNullable<Json>
          start_hidden?: boolean
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_routes_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: true
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_inbox: {
        Row: {
          ciphertext: string
          created_at: string
          device_id: string | null
          epk: string
          id: string
          iv: string
          key_id: string
          kind: string
          ref: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          created_at?: string
          device_id?: string | null
          epk: string
          id?: string
          iv: string
          key_id: string
          kind: string
          ref?: string
          user_id: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          device_id?: string | null
          epk?: string
          id?: string
          iv?: string
          key_id?: string
          kind?: string
          ref?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_inbox_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_inbox_confirms: {
        Row: {
          answered_at: string | null
          car_tag: string
          created_at: string
          device_id: string
          expires_at: string
          id: string
          key_id: string | null
          state: string
          tag: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          car_tag: string
          created_at?: string
          device_id: string
          expires_at: string
          id: string
          key_id?: string | null
          state?: string
          tag?: string | null
          user_id: string
        }
        Update: {
          answered_at?: string | null
          car_tag?: string
          created_at?: string
          device_id?: string
          expires_at?: string
          id?: string
          key_id?: string | null
          state?: string
          tag?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_inbox_confirms_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_inbox_keys: {
        Row: {
          created_at: string
          key_id: string
          public_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key_id?: string
          public_key: string
          user_id?: string
        }
        Update: {
          created_at?: string
          key_id?: string
          public_key?: string
          user_id?: string
        }
        Relationships: []
      }
      vault_items: {
        Row: {
          ciphertext: string
          iv: string
          kind: string
          ref: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          iv: string
          kind: string
          ref?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Update: {
          ciphertext?: string
          iv?: string
          kind?: string
          ref?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      vault_keys: {
        Row: {
          created_at: string
          credential_id: string
          label: string
          prf_salt: string
          user_id: string
          wrapped_dk: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credential_id: string
          label: string
          prf_salt: string
          user_id?: string
          wrapped_dk: string
        }
        Update: {
          created_at?: string
          credential_id?: string
          label?: string
          prf_salt?: string
          user_id?: string
          wrapped_dk?: string
        }
        Relationships: []
      }
      vault_restore_requests: {
        Row: {
          answered_at: string | null
          car_epk: string
          ciphertext: string | null
          created_at: string
          device_id: string
          epk: string | null
          expires_at: string
          finished_at: string | null
          id: string
          iv: string | null
          result: string | null
          state: string
          tag: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          car_epk: string
          ciphertext?: string | null
          created_at?: string
          device_id: string
          epk?: string | null
          expires_at: string
          finished_at?: string | null
          id: string
          iv?: string | null
          result?: string | null
          state?: string
          tag: string
          user_id: string
        }
        Update: {
          answered_at?: string | null
          car_epk?: string
          ciphertext?: string | null
          created_at?: string
          device_id?: string
          epk?: string | null
          expires_at?: string
          finished_at?: string | null
          id?: string
          iv?: string | null
          result?: string | null
          state?: string
          tag?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_restore_requests_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "car_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_write_log: {
        Row: {
          at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          user_id: string
        }
        Update: {
          at?: string
          user_id?: string
        }
        Relationships: []
      }
      vehicle_config_snapshots: {
        Row: {
          config_head: string
          config_tail: string
          created_at: string
          firmware: string | null
          id: string
          items: NonNullable<Json>
          label: string
          taken_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config_head: string
          config_tail: string
          created_at?: string
          firmware?: string | null
          id?: string
          items?: NonNullable<Json>
          label: string
          taken_at: string
          user_id?: string
        }
        Update: {
          config_head?: string
          config_tail?: string
          created_at?: string
          firmware?: string | null
          id?: string
          items?: NonNullable<Json>
          label?: string
          taken_at?: string
          user_id?: string
        }
        Relationships: []
      }
      vehicle_data_sharing: {
        Row: {
          battery_community: boolean
          consumption_atlas: boolean
          consumption_atlas_at: string | null
          consumption_atlas_by: string | null
          eco_league: boolean
          fault_matching: boolean
          updated_at: string
          updated_by: string | null
          vehicle_id: string
          verified_km_public: boolean
        }
        ComputedFields: never
        Insert: {
          battery_community?: boolean
          consumption_atlas?: boolean
          consumption_atlas_at?: string | null
          consumption_atlas_by?: string | null
          eco_league?: boolean
          fault_matching?: boolean
          updated_at?: string
          updated_by?: string | null
          vehicle_id: string
          verified_km_public?: boolean
        }
        Update: {
          battery_community?: boolean
          consumption_atlas?: boolean
          consumption_atlas_at?: string | null
          consumption_atlas_by?: string | null
          eco_league?: boolean
          fault_matching?: boolean
          updated_at?: string
          updated_by?: string | null
          vehicle_id?: string
          verified_km_public?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_data_sharing_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "vehicle_data_sharing_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: true
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_invites: {
        Row: {
          car_role: string
          code_hash: string
          created_at: string
          created_by: string
          expires_at: string
          id: string
          used_at: string | null
          used_by: string | null
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          car_role?: string
          code_hash: string
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          used_at?: string | null
          used_by?: string | null
          vehicle_id: string
        }
        Update: {
          car_role?: string
          code_hash?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          used_at?: string | null
          used_by?: string | null
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_invites_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "vehicle_invites_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_members: {
        Row: {
          car_role: string
          joined_at: string
          user_id: string
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          car_role?: string
          joined_at?: string
          user_id: string
          vehicle_id: string
        }
        Update: {
          car_role?: string
          joined_at?: string
          user_id?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_members_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicle_km_leaderboard"
            referencedColumns: ["vehicle_id"]
          },
          {
            foreignKeyName: "vehicle_members_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          color: string | null
          created_at: string
          created_by: string | null
          id: string
          join_code: string | null
          model: string | null
          plate: string | null
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          join_code?: string | null
          model?: string | null
          plate?: string | null
        }
        Update: {
          color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          join_code?: string | null
          model?: string | null
          plate?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      charging_cost_stats: {
        Row: {
          avg_cost_per_kwh: number | null
          network: string | null
          sample_count: number | null
          station_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "charging_stations_network_fkey"
            columns: ["network"]
            isOneToOne: false
            referencedRelation: "charging_networks"
            referencedColumns: ["slug"]
          },
        ]
      }
      community_totals: {
        Row: {
          contributor_count: number | null
          total_km: number | null
          total_trips: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      content_reaction_counts: {
        Row: {
          like_count: number | null
          part_purchase_id: string | null
          service_entry_id: string | null
          trip_log_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "content_reactions_part_purchase_id_fkey"
            columns: ["part_purchase_id"]
            isOneToOne: false
            referencedRelation: "part_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reactions_service_entry_id_fkey"
            columns: ["service_entry_id"]
            isOneToOne: false
            referencedRelation: "service_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_reactions_trip_log_id_fkey"
            columns: ["trip_log_id"]
            isOneToOne: false
            referencedRelation: "trip_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_cost_stats: {
        Row: {
          avg_cost_per_year_uyu: number | null
          coverage_level: string | null
          provider: string | null
          sample_count: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "insurance_quotes_provider_fkey"
            columns: ["provider"]
            isOneToOne: false
            referencedRelation: "insurance_providers"
            referencedColumns: ["slug"]
          },
        ]
      }
      public_profiles: {
        Row: {
          display_name: string | null
          id: string | null
        }
        ComputedFields: never
        Insert: {
          display_name?: string | null
          id?: string | null
        }
        Update: {
          display_name?: string | null
          id?: string | null
        }
        Relationships: []
      }
      service_cost_stats_by_city: {
        Row: {
          avg_cost_uyu: number | null
          city: string | null
          entry_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      station_reliability: {
        Row: {
          failure_count: number | null
          failure_ratio: number | null
          last_report_at: string | null
          report_count: number | null
          station_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "station_reports_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "charging_stations"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_stats_by_model: {
        Row: {
          avg_distance_km: number | null
          avg_speed_kmh: number | null
          model: string | null
          trip_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      vehicle_km_leaderboard: {
        Row: {
          member_names: string[] | null
          total_km: number | null
          trip_count: number | null
          vehicle_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      account_delete_finish: { Args: { p_vehicles: string[] }; Returns: number }
      account_delete_prepare: { Args: { p_user: string }; Returns: Json }
      account_deletion_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_car_activation_flag_review: {
        Args: { p_flag: number; p_note?: string; p_reviewed?: boolean }
        Returns: undefined
      }
      admin_car_activation_flags: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_car_data_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          cars: number
          with_data: number
        }[]
      }
      admin_decide_car_beta_request: {
        Args: { p_approve: boolean; p_request: string }
        Returns: undefined
      }
      admin_installer_activation_add: {
        Args: { p_email: string; p_note?: string }
        Returns: Json
      }
      admin_installer_activation_issues: {
        Args: {
          p_account_tag?: number
          p_car_hash?: string
          p_code_ref?: string
          p_limit?: number
          p_user?: string
        }
        Returns: Json
      }
      admin_installer_activation_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_installer_activation_remove_car: {
        Args: { p_car_hash: string; p_user: string }
        Returns: undefined
      }
      admin_installer_activation_set_limits: {
        Args: {
          p_daily_limit: number
          p_max_cars: number
          p_user: string
          p_validity_days: number
        }
        Returns: undefined
      }
      admin_installer_activation_set_revoked: {
        Args: { p_revoked: boolean; p_user: string }
        Returns: undefined
      }
      admin_license_deactivate: {
        Args: { p_license: string }
        Returns: undefined
      }
      admin_license_give: {
        Args: { p_account: string; p_license: string }
        Returns: undefined
      }
      admin_license_grant: {
        Args: { p_car?: string; p_user: string }
        Returns: undefined
      }
      admin_license_list: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_license_move_back: {
        Args: { p_license: string }
        Returns: undefined
      }
      admin_license_return: { Args: { p_license: string }; Returns: undefined }
      admin_license_suspend: {
        Args: { p_license: string; p_on: boolean }
        Returns: undefined
      }
      admin_list_car_beta_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          beta: boolean
          created_at: string
          id: string
          linked: boolean
          members: string
          requested_by_name: string
          vehicle_id: string
        }[]
      }
      admin_list_car_updates: {
        Args: Record<PropertyKey, never>
        Returns: {
          accepts_after: boolean
          applied: number
          beta: boolean
          channel: string
          checked_at: string
          firmware: string
          installed: Json
          last_line: string
          members: string
          offered_serial: number
          phase: string
          reported_at: string
          serial: number
          vehicle_id: string
        }[]
      }
      admin_list_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          banned_at: string
          city: string
          created_at: string
          display_name: string
          id: string
          is_moderator: boolean
          model: string
          purchase_count: number
          service_count: number
          trip_count: number
          vehicle_member_count: number
        }[]
      }
      admin_publish_car_data: {
        Args: {
          p_channel: string
          p_manifest: string
          p_note?: string
          p_signature: string
        }
        Returns: string
      }
      admin_publish_car_release: {
        Args: {
          p_after?: number
          p_cap?: number
          p_channel: string
          p_confirm?: boolean
          p_download_base: string
          p_manifest: string
          p_note?: string
          p_signature: string
        }
        Returns: string
      }
      admin_set_car_beta: {
        Args: { p_beta: boolean; p_vehicle: string }
        Returns: undefined
      }
      admin_set_car_release_cap: {
        Args: { p_cap: number; p_release: string }
        Returns: undefined
      }
      admin_set_user_banned: {
        Args: { banned: boolean; target_user: string }
        Returns: undefined
      }
      admin_set_user_moderator: {
        Args: { make_moderator: boolean; target_user: string }
        Returns: undefined
      }
      admin_withdraw_car_data: { Args: { p_id: string }; Returns: undefined }
      admin_withdraw_car_release: {
        Args: { p_release: string }
        Returns: undefined
      }
      admin0059_publish_car_release: {
        Args: {
          p_channel: string
          p_download_base: string
          p_manifest: string
          p_note?: string
          p_signature: string
        }
        Returns: string
      }
      admin0059_set_car_beta: {
        Args: { p_beta: boolean; p_vehicle: string }
        Returns: undefined
      }
      admin0059_set_car_release_cap: {
        Args: { p_cap: number; p_release: string }
        Returns: undefined
      }
      answer_car_vault_confirm: {
        Args: { p_key_id: string; p_request_id: string; p_tag: string }
        Returns: undefined
      }
      answer_car_vault_restore: {
        Args: {
          p_ciphertext: string
          p_epk: string
          p_iv: string
          p_request_id: string
        }
        Returns: undefined
      }
      answer_family_admin_offer: {
        Args: { p_accept: boolean; p_id: string }
        Returns: undefined
      }
      answer_license_claim: {
        Args: { p_answer: string; p_license: string }
        Returns: Json
      }
      answer_pin_request: {
        Args: { p_accept: boolean; p_code: string }
        Returns: Json
      }
      assert_moderator: { Args: Record<PropertyKey, never>; Returns: undefined }
      battery_health_community: {
        Args: Record<PropertyKey, never>
        Returns: {
          km_band: number
          median_capacity_kwh: number
          model: string
          vehicles: number
        }[]
      }
      can_control_car: { Args: { p_vehicle_id: string }; Returns: boolean }
      can_read_car_diagnostic: {
        Args: { p_vehicle_id: string }
        Returns: boolean
      }
      can_read_installer_report: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      cancel_car_guest_request: { Args: { p_car?: string }; Returns: Json }
      cancel_car_order: { Args: { p_id: string }; Returns: Json }
      cancel_family_admin_offer: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      car_act_store: {
        Args: { p_act: Json; p_device: string }
        Returns: undefined
      }
      car_activation_check: {
        Args: { p_device: string; p_hash: string; p_prev: string }
        Returns: undefined
      }
      car_claim_diag_issue: { Args: { p_upload_id: string }; Returns: Json }
      car_clean_text: { Args: { max_len: number; t: string }; Returns: string }
      car_connected: {
        Args: { p_car: string; p_vehicle: string }
        Returns: Record<string, unknown>
      }
      car_consumption_compare: {
        Args: { p_device_id: string; p_have?: string; p_ts: number }
        Returns: Json
      }
      car_data_candidates: { Args: { p_device_id: string }; Returns: Json }
      car_data_manifest_header: {
        Args: { p_manifest: string }
        Returns: {
          expires: number
          files: number
          is_kill: boolean
          issued: number
          kits: number
          rollout_percent: number
          rollout_salt: string
          serial: number
        }[]
      }
      car_data_sharing: {
        Args: {
          p_chosen_at?: number
          p_device_id: string
          p_set?: boolean
          p_ts: number
        }
        Returns: Json
      }
      car_device_accept: {
        Args: { p_device_id: string; p_kind?: string; p_ts: number }
        Returns: Record<string, unknown>
      }
      car_device_public_key: { Args: { p_device_id: string }; Returns: string }
      car_diagnostic_vehicle_labels: {
        Args: { p_ids: string[] }
        Returns: {
          member_names: string[]
          vehicle_id: string
        }[]
      }
      car_disconnected_notice: {
        Args: { p_device: string; p_vehicle: string }
        Returns: undefined
      }
      car_firmware_versions: {
        Args: Record<PropertyKey, never>
        Returns: {
          cars: number
          fw_version: string
          last_seen_month: string
        }[]
      }
      car_guest_expire: { Args: { p_vehicle: string }; Returns: undefined }
      car_guest_notify: {
        Args: {
          p_actor: string
          p_except: string
          p_title: string
          p_vehicle: string
        }
        Returns: undefined
      }
      car_guest_store: {
        Args: { p_device: string; p_guest: Json; p_vehicle: string }
        Returns: Json
      }
      car_heartbeat: {
        Args: {
          p_app_version?: string
          p_device_id: string
          p_profile?: Json
          p_ts: number
        }
        Returns: Json
      }
      car_license_call: {
        Args: {
          p_ack?: string
          p_car: string
          p_choice?: string
          p_device_id: string
          p_ts: number
        }
        Returns: Json
      }
      car_license_notice: {
        Args: {
          p_device_id: string
          p_event: number
          p_license: string
          p_nonce: string
        }
        Returns: boolean
      }
      car_location_purge_unlinked: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      car_manifest_after: { Args: { p_manifest: string }; Returns: number }
      car_manifest_apps: {
        Args: { p_manifest: string }
        Returns: {
          package: string
          version_code: number
        }[]
      }
      car_manifest_header: {
        Args: { p_manifest: string }
        Returns: {
          expires: number
          is_kill: boolean
          rollout_percent: number
          rollout_salt: string
          serial: number
        }[]
      }
      car_navigate_args_ok: { Args: { p_args: Json }; Returns: boolean }
      car_notify_expiring_chains: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      car_order_result: {
        Args: {
          p_code: string
          p_device_id: string
          p_id: string
          p_state: string
          p_text: string
          p_ts: number
        }
        Returns: Json
      }
      car_order_sender: { Args: { p_display_name: string }; Returns: string }
      car_orders_expire: { Args: { p_vehicle_id: string }; Returns: undefined }
      car_pin_guard: {
        Args: { p_device_id: string; p_poll: boolean; p_ts: number }
        Returns: string
      }
      car_pin_may_answer: { Args: { p_vehicle: string }; Returns: boolean }
      car_pin_poll: {
        Args: { p_device_id: string; p_nonce: string; p_ts: number }
        Returns: Json
      }
      car_pin_request: {
        Args: { p_device_id: string; p_nonce: string; p_ts: number }
        Returns: Json
      }
      car_place_screen: {
        Args: { p_by: string; p_car: string; p_hash: string; p_vehicle: string }
        Returns: Record<string, unknown>
      }
      car_poll_orders: {
        Args: {
          p_act?: Json
          p_device_id: string
          p_guest?: Json
          p_live: Json
          p_ts: number
        }
        Returns: Json
      }
      car_release_chain: {
        Args: { p_serial: number }
        Returns: {
          expires_at: string
          serial: number
        }[]
      }
      car_release_check: {
        Args: {
          p_after: number
          p_channel: string
          p_confirm: boolean
          p_manifest: string
        }
        Returns: undefined
      }
      car_release_content: {
        Args: { p_serial: number }
        Returns: {
          package: string
          version_code: number
        }[]
      }
      car_release_diag_issue: { Args: { p_upload_id: string }; Returns: Json }
      car_release_notes: {
        Args: { p_limit?: number }
        Returns: {
          apps: Json
          channel: string
          note: string
          notices: Json
          published_at: string
          serial: number
        }[]
      }
      car_release_withdrawn: {
        Args: { p_release_serial: number }
        Returns: boolean
      }
      car_requeue_diag_issue_closure: {
        Args: { p_issue_number: number }
        Returns: Json
      }
      car_set_diag_issue: {
        Args: { p_issue_number: number; p_upload_id: string }
        Returns: Json
      }
      car_store_status: {
        Args: {
          p_device_id: string
          p_live: boolean
          p_status: Json
          p_vehicle_id: string
        }
        Returns: Json
      }
      car_submit_charge_draft: {
        Args: { p_device_id: string; p_draft: Json; p_ts: number }
        Returns: Json
      }
      car_submit_data: {
        Args: { p_device_id: string; p_draft: Json; p_ts: number }
        Returns: Json
      }
      car_submit_diag_part: {
        Args: {
          p_apps: Json
          p_car?: string
          p_data: string
          p_device_id: string
          p_note: string
          p_part: number
          p_parts: number
          p_ts: number
          p_upload_id: string
        }
        Returns: Json
      }
      car_submit_location: {
        Args: {
          p_device_id: string
          p_mode: string
          p_point: Json
          p_ts: number
        }
        Returns: Json
      }
      car_submit_status: {
        Args: { p_device_id: string; p_status: Json; p_ts: number }
        Returns: Json
      }
      car_submit_trip_draft: {
        Args: { p_device_id: string; p_draft: Json; p_ts: number }
        Returns: Json
      }
      car_take_diag_issue_closures: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      car_unpair: { Args: { p_device_id: string; p_ts: number }; Returns: Json }
      car_update_check: {
        Args: { p_device_id: string; p_report: Json; p_ts: number }
        Returns: Json
      }
      car_update_notices: {
        Args: Record<PropertyKey, never>
        Returns: {
          label: string
          package: string
          version_code: number
        }[]
      }
      car_update_offered: {
        Args: { p_device_id: string; p_serial: number }
        Returns: undefined
      }
      car_update_report: {
        Args: {
          p_device_id: string
          p_last: string
          p_phase: string
          p_serial: number
          p_ts: number
        }
        Returns: Json
      }
      car_vault_confirm_poll: {
        Args: { p_device_id: string; p_request_id: string; p_ts: number }
        Returns: Json
      }
      car_vault_confirm_request: {
        Args: {
          p_car_tag: string
          p_device_id: string
          p_request_id: string
          p_ts: number
        }
        Returns: Json
      }
      car_vault_inbox_key: {
        Args: { p_device_id: string; p_ts: number }
        Returns: Json
      }
      car_vault_inbox_put: {
        Args: {
          p_ciphertext: string
          p_device_id: string
          p_epk: string
          p_iv: string
          p_key_id: string
          p_kind: string
          p_ref?: string
          p_ts: number
        }
        Returns: Json
      }
      car_vault_key_status: {
        Args: { p_device_id: string; p_refs: string[]; p_ts: number }
        Returns: Json
      }
      car_vault_recipient: { Args: { p_device_id: string }; Returns: string }
      car_vault_restore_finish: {
        Args: {
          p_device_id: string
          p_request_id: string
          p_result: string
          p_ts: number
        }
        Returns: Json
      }
      car_vault_restore_poll: {
        Args: { p_device_id: string; p_request_id: string; p_ts: number }
        Returns: Json
      }
      car_vault_restore_request: {
        Args: {
          p_car_epk: string
          p_device_id: string
          p_request_id: string
          p_tag: string
          p_ts: number
        }
        Returns: Json
      }
      car_vehicle_member_names: {
        Args: { p_vehicle_id: string }
        Returns: Json
      }
      claim_car_pairing: {
        Args: { p_car?: string; p_code: string; p_name?: string }
        Returns: Json
      }
      claim_installer_sign_in: { Args: { p_code: string }; Returns: boolean }
      cleanup_orphan_vehicle: { Args: { v_id: string }; Returns: undefined }
      confirm_car_charge_draft: {
        Args: { p_id: string; p_note?: string; p_status?: string }
        Returns: string
      }
      consumption_atlas: {
        Args: Record<PropertyKey, never>
        Returns: {
          bucket: string
          dimension: string
          km: number
          kwh_per_100km: number
          trips: number
          vehicles: number
        }[]
      }
      content_target: {
        Args: { p_purchase: string; p_service: string; p_trip: string }
        Returns: Record<string, unknown>
      }
      create_car_order: {
        Args: { p_args: Json; p_car?: string; p_kind: string }
        Returns: Json
      }
      create_family_invite: {
        Args: { p_role?: string }
        Returns: {
          car_role: string
          code: string
          expires_at: string
        }[]
      }
      current_user_vehicle_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      delete_my_car_data: { Args: { p_kind: string }; Returns: number }
      eco_league: {
        Args: { p_month?: string }
        Returns: {
          km: number
          member_names: string[]
          regen_kwh: number
          regen_pct: number
          trips: number
          vehicle_id: string
        }[]
      }
      family_admin_must_hand_over: { Args: { p_uid: string }; Returns: boolean }
      family_invite_hash: { Args: { p_code: string }; Returns: string }
      family_invite_open: {
        Args: { p_code: string }
        Returns: {
          car_role: string
          code_hash: string
          created_at: string
          created_by: string
          expires_at: string
          id: string
          used_at: string | null
          used_by: string | null
          vehicle_id: string
        }
        SetofOptions: {
          from: "*"
          to: "vehicle_invites"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      family_invite_preview: { Args: { p_code: string }; Returns: Json }
      fault_code_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          source: string
          vehicles: number
        }[]
      }
      generate_car_pairing_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_family_invite_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_join_code: { Args: Record<PropertyKey, never>; Returns: string }
      get_car_guest_mode: { Args: Record<PropertyKey, never>; Returns: Json }
      get_car_location: { Args: Record<PropertyKey, never>; Returns: Json }
      installer_activation_begin: {
        Args: {
          p_car_hash: string
          p_linked?: boolean
          p_parse_error: string
          p_user: string
        }
        Returns: Json
      }
      installer_activation_car_counts: {
        Args: { p_released_at: string }
        Returns: boolean
      }
      installer_activation_car_frees_at: {
        Args: { p_released_at: string }
        Returns: string
      }
      installer_activation_car_status: {
        Args: { p_hash: string; p_user: string }
        Returns: {
          other: boolean
          other_seen: string
          own: boolean
          own_seen: string
        }[]
      }
      installer_activation_linked_hash: {
        Args: { p_user: string }
        Returns: string
      }
      installer_activation_mark_released: {
        Args: {
          p_at?: string
          p_by: string
          p_hashes: string[]
          p_vehicle: string
        }
        Returns: number
      }
      installer_activation_new_tag: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      installer_activation_parse_request: {
        Args: { p_text: string }
        Returns: string
      }
      installer_activation_record: {
        Args: {
          p_car_hash: string
          p_code_ref: string
          p_expiry_day: number
          p_issue_day: number
          p_key_id: number
          p_user: string
        }
        Returns: Json
      }
      installer_claim_report_issue: {
        Args: { p_upload_id: string }
        Returns: Json
      }
      installer_link_consent: {
        Args: { p_consent?: boolean; p_request: string }
        Returns: Json
      }
      installer_release_report_issue: {
        Args: { p_upload_id: string }
        Returns: Json
      }
      installer_set_report_issue: {
        Args: { p_issue_number: number; p_upload_id: string }
        Returns: Json
      }
      installer_sign_in_status: {
        Args: { p_code: string; p_secret_hash: string }
        Returns: Json
      }
      installer_submit_report_part: {
        Args: {
          p_data: string
          p_part: number
          p_parts: number
          p_secret_hash: string
          p_summary: Json
          p_upload_id: string
        }
        Returns: Json
      }
      is_active_moderator: { Args: { uid: string }; Returns: boolean }
      is_car_release_publisher: { Args: { uid: string }; Returns: boolean }
      is_p256_spki: { Args: { k: string }; Returns: boolean }
      is_user_banned: { Args: { uid: string }; Returns: boolean }
      join_vehicle_by_code: { Args: { code: string }; Returns: string }
      leave_car_beta: { Args: Record<PropertyKey, never>; Returns: undefined }
      leave_license_on_car: { Args: { p_license: string }; Returns: Json }
      license_account_deleted: {
        Args: { p_account: string }
        Returns: undefined
      }
      license_activate: {
        Args: { p_account: string; p_car_hash: string; p_days?: number }
        Returns: Json
      }
      license_answer: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      license_claim_answer: {
        Args: { p_answer: string; p_holder: string; p_license: string }
        Returns: Json
      }
      license_claim_lapsed: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      license_code_days: { Args: Record<PropertyKey, never>; Returns: number }
      license_codes_start: { Args: Record<PropertyKey, never>; Returns: number }
      license_confirm: {
        Args: { p_car_hash: string; p_license: string }
        Returns: Json
      }
      license_counts: {
        Args: { p_account: string }
        Returns: {
          total: number
          used: number
        }[]
      }
      license_deactivate: {
        Args: { p_license: string; p_moderator?: string }
        Returns: Json
      }
      license_deletion_fate: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: string
      }
      license_frees_sooner: {
        Args: { p_account: string; p_car_hash: string; p_day: number }
        Returns: boolean
      }
      license_give_new: {
        Args: { p_account: string; p_count: number; p_moderator: string }
        Returns: number
      }
      license_last_event: { Args: { p_license: string }; Returns: number }
      license_leave_taken: {
        Args: { p_holder: string; p_license: string }
        Returns: Json
      }
      license_link: {
        Args: { p_account: string; p_car_hash: string; p_vehicle: string }
        Returns: Json
      }
      license_link_screen: {
        Args: { p_account: string; p_car_hash: string; p_vehicle: string }
        Returns: string
      }
      license_lock: {
        Args: { p_account: string; p_car_hash: string }
        Returns: undefined
      }
      license_log: {
        Args: {
          p_actor: string
          p_actor_kind: string
          p_car_hash: string
          p_kind: string
          p_license: string
        }
        Returns: undefined
      }
      license_moderate: {
        Args: { p_license: string }
        Returns: {
          car_hash: string | null
          claim_at: string | null
          claim_by: string | null
          claim_refused: string | null
          claim_vehicle: string | null
          code_ref: string | null
          created_at: string
          deactivate_at: string | null
          expiry_day: number | null
          holder: string | null
          id: string
          issue_day: number | null
          renewals: number
          state: string
          suspended_at: string | null
          tag: number
          updated_at: string
          vehicle_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "licenses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      license_new_tag: { Args: Record<PropertyKey, never>; Returns: number }
      license_none: {
        Args: { p_account: string; p_vehicle: string }
        Returns: Json
      }
      license_notify: {
        Args: {
          p_kind: string
          p_license: string
          p_title: string
          p_user: string
        }
        Returns: undefined
      }
      license_on_car_usable: {
        Args: { p_account: string; p_car_hash: string }
        Returns: boolean
      }
      license_origin: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: string
      }
      license_other_vehicle: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
          p_account: string
        }
        Returns: string
      }
      license_person: { Args: { p_user: string }; Returns: Json }
      license_place: { Args: { p_account: string }; Returns: undefined }
      license_put: {
        Args: {
          p_account: string
          p_car_hash: string
          p_kind: string
          p_vehicle: string
        }
        Returns: Json
      }
      license_received_on: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: string
      }
      license_refusal: {
        Args: { p_day?: number; p_error: string }
        Returns: Json
      }
      license_renew: {
        Args: { p_car_hash: string; p_days?: number; p_vehicle: string }
        Returns: Json
      }
      license_set_free: {
        Args: { p_license: string }
        Returns: {
          car_hash: string | null
          claim_at: string | null
          claim_by: string | null
          claim_refused: string | null
          claim_vehicle: string | null
          code_ref: string | null
          created_at: string
          deactivate_at: string | null
          expiry_day: number | null
          holder: string | null
          id: string
          issue_day: number | null
          renewals: number
          state: string
          suspended_at: string | null
          tag: number
          updated_at: string
          vehicle_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "licenses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      license_set_suspended: {
        Args: { p_license: string; p_moderator: string; p_on: boolean }
        Returns: undefined
      }
      license_settle: {
        Args: { p_account: string; p_car_hash: string }
        Returns: undefined
      }
      license_signed: {
        Args: { p_code_ref: string; p_expiry_day: number; p_license: string }
        Returns: boolean
      }
      license_state: {
        Args: {
          l: Omit<
            Database["public"]["Tables"]["licenses"]["Row"],
            Database["public"]["Tables"]["licenses"]["ComputedFields"]
          >
        }
        Returns: string
      }
      license_suspend_account: {
        Args: { p_account: string; p_moderator?: string; p_on: boolean }
        Returns: number
      }
      license_take_unlinked: {
        Args: {
          p_actor: string
          p_car_hash: string
          p_device: string
          p_vehicle: string
        }
        Returns: undefined
      }
      license_taken_from: {
        Args: { p_device?: string; p_holder: string; p_vehicle: string }
        Returns: {
          car_hash: string | null
          claim_at: string | null
          claim_by: string | null
          claim_refused: string | null
          claim_vehicle: string | null
          code_ref: string | null
          created_at: string
          deactivate_at: string | null
          expiry_day: number | null
          holder: string | null
          id: string
          issue_day: number | null
          renewals: number
          state: string
          suspended_at: string | null
          tag: number
          updated_at: string
          vehicle_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "licenses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      license_to_notify: {
        Args: { p_car_hash: string; p_revoked: boolean; p_vehicle: string }
        Returns: {
          car_hash: string | null
          claim_at: string | null
          claim_by: string | null
          claim_refused: string | null
          claim_vehicle: string | null
          code_ref: string | null
          created_at: string
          deactivate_at: string | null
          expiry_day: number | null
          holder: string | null
          id: string
          issue_day: number | null
          renewals: number
          state: string
          suspended_at: string | null
          tag: number
          updated_at: string
          vehicle_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "licenses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      license_today: { Args: Record<PropertyKey, never>; Returns: number }
      license_unlink: {
        Args: {
          p_actor?: string
          p_car_hash: string
          p_choice: string
          p_vehicle: string
        }
        Returns: Json
      }
      license_unlink_car: {
        Args: {
          p_actor: string
          p_car_hash: string
          p_choice: string
          p_device?: string
          p_vehicle: string
        }
        Returns: Json
      }
      licenses_convert: { Args: Record<PropertyKey, never>; Returns: number }
      licenses_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      licenses_used: { Args: Record<PropertyKey, never>; Returns: boolean }
      mark_notifications_read: {
        Args: { p_ids?: string[] }
        Returns: undefined
      }
      my_car_beta: { Args: Record<PropertyKey, never>; Returns: Json }
      my_car_license: { Args: Record<PropertyKey, never>; Returns: Json }
      my_car_role: { Args: Record<PropertyKey, never>; Returns: string }
      my_installer_activation: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      my_installer_sign_ins: {
        Args: Record<PropertyKey, never>
        Returns: {
          claimed_at: string
          code: string
          token_expires_at: string
        }[]
      }
      my_license_notice: {
        Args: { p_device?: string; p_license?: string }
        Returns: Json
      }
      my_licenses: { Args: Record<PropertyKey, never>; Returns: Json }
      my_licenses_on_delete: { Args: Record<PropertyKey, never>; Returns: Json }
      my_pin_request: { Args: { p_code: string }; Returns: Json }
      my_setup_progress: { Args: Record<PropertyKey, never>; Returns: Json }
      ocm_tiles_begin: {
        Args: { p_can_fetch?: boolean; p_client: string; p_tiles: string[] }
        Returns: Json
      }
      ocm_tiles_fail: {
        Args: { p_keys: string[]; p_reason: string }
        Returns: undefined
      }
      ocm_tiles_store: { Args: { p_tiles: Json }; Returns: number }
      offer_family_admin: {
        Args: { p_reason?: string; p_user: string }
        Returns: string
      }
      poll_car_pairing: { Args: { p_code: string }; Returns: Json }
      reject_car_vault_confirm: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      reject_car_vault_restore: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      release_my_car: { Args: { p_delete_data?: boolean }; Returns: Json }
      release_my_car_with_license: {
        Args: { p_delete_data: boolean; p_license: string }
        Returns: Json
      }
      remove_vehicle_member: {
        Args: { target_user: string }
        Returns: undefined
      }
      report_car_disconnect: { Args: { p_device_id: string }; Returns: Json }
      request_car_beta: { Args: Record<PropertyKey, never>; Returns: string }
      request_car_pairing: {
        Args: { p_act?: string; p_device_name?: string; p_public_key: string }
        Returns: Json
      }
      request_installer_sign_in: {
        Args: { p_secret_hash: string; p_source?: string }
        Returns: Json
      }
      reset_my_vehicle: { Args: Record<PropertyKey, never>; Returns: string }
      revoke_car_device: { Args: { p_device_id: string }; Returns: undefined }
      revoke_installer_sign_in: { Args: { p_code: string }; Returns: boolean }
      search_community_content: {
        Args: { result_limit?: number; search_query: string }
        Returns: {
          category: string
          created_at: string
          id: string
          kind: string
          rank: number
          subtitle: string
          title: string
        }[]
      }
      set_car_guest_mode: {
        Args: { p_car?: string; p_on: boolean }
        Returns: Json
      }
      set_vehicle_data_sharing: {
        Args: { p_key: string; p_on: boolean }
        Returns: undefined
      }
      set_vehicle_member_role: {
        Args: { p_role: string; p_user: string }
        Returns: undefined
      }
      trip_hidden_place_forget: { Args: { p_place: string }; Returns: Json }
      trip_publish: {
        Args: { p_choice: Json; p_draft: string; p_fields: Json; p_fingerprint: string }
        Returns: Json
      }
      trip_publish_preview: { Args: { p_choice: Json; p_draft: string }; Returns: Json }
      unaccent: { Args: { "": string }; Returns: string }
      vault_restore_sweep: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      vehicle_member_names: { Args: { p_vehicle: string }; Returns: string[] }
      vehicle_shares: {
        Args: { p_key: string; p_vehicle: string }
        Returns: boolean
      }
      verified_km_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: {
          km_verified: number
          member_names: string[]
          odometer_km: number
          vehicle_id: string
          verified_since: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
