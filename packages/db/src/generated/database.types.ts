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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      account_payments: {
        Row: {
          amount_cents: number
          external_reference: string | null
          id: string
          method: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at: string
          order_id: string
          recorded_at: string
          shift_id: string | null
          staff_id: string | null
          store_id: string
          transaction_id: string | null
        }
        Insert: {
          amount_cents: number
          external_reference?: string | null
          id?: string
          method: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at: string
          order_id: string
          recorded_at?: string
          shift_id?: string | null
          staff_id?: string | null
          store_id: string
          transaction_id?: string | null
        }
        Update: {
          amount_cents?: number
          external_reference?: string | null
          id?: string
          method?: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at?: string
          order_id?: string
          recorded_at?: string
          shift_id?: string | null
          staff_id?: string | null
          store_id?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "institution_statements"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "account_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_payments_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_payments_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_payments_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "account_payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "account_payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_staff_id: string | null
          after_value: Json | null
          approver_staff_id: string | null
          before_value: Json | null
          device_id: string | null
          entity_id: string | null
          entity_table: string
          id: string
          occurred_at: string
          reason: string | null
          recorded_at: string
          store_id: string
        }
        Insert: {
          action: string
          actor_staff_id?: string | null
          after_value?: Json | null
          approver_staff_id?: string | null
          before_value?: Json | null
          device_id?: string | null
          entity_id?: string | null
          entity_table: string
          id?: string
          occurred_at: string
          reason?: string | null
          recorded_at?: string
          store_id: string
        }
        Update: {
          action?: string
          actor_staff_id?: string | null
          after_value?: Json | null
          approver_staff_id?: string | null
          before_value?: Json | null
          device_id?: string | null
          entity_id?: string | null
          entity_table?: string
          id?: string
          occurred_at?: string
          reason?: string | null
          recorded_at?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_staff_id_fkey"
            columns: ["actor_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_approver_staff_id_fkey"
            columns: ["approver_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_accounts: {
        Row: {
          account_name: string
          account_number: string
          account_type: string | null
          bank_name: string
          branch_code: string
          created_at: string
          id: string
          is_active: boolean
          sort_order: number
          store_id: string
          updated_at: string
        }
        Insert: {
          account_name: string
          account_number: string
          account_type?: string | null
          bank_name: string
          branch_code: string
          created_at?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          store_id: string
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          account_type?: string | null
          bank_name?: string
          branch_code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movements: {
        Row: {
          amount_cents: number
          approved_by_staff_id: string | null
          id: string
          kind: "pickup" | "payout" | "petty_cash"
          occurred_at: string
          reason: string
          recorded_at: string
          shift_id: string
          staff_id: string | null
          store_id: string
        }
        Insert: {
          amount_cents: number
          approved_by_staff_id?: string | null
          id?: string
          kind: "pickup" | "payout" | "petty_cash"
          occurred_at: string
          reason: string
          recorded_at?: string
          shift_id: string
          staff_id?: string | null
          store_id: string
        }
        Update: {
          amount_cents?: number
          approved_by_staff_id?: string | null
          id?: string
          kind?: "pickup" | "payout" | "petty_cash"
          occurred_at?: string
          reason?: string
          recorded_at?: string
          shift_id?: string
          staff_id?: string | null
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          parent_id: string | null
          sort_order: number
          store_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          parent_id?: string | null
          sort_order?: number
          store_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          parent_id?: string | null
          sort_order?: number
          store_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categories_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          id_number: string | null
          institution_id: string | null
          phone: string
          store_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          id_number?: string | null
          institution_id?: string | null
          phone: string
          store_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          id_number?: string | null
          institution_id?: string | null
          phone?: string
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      damage_fee_tiers: {
        Row: {
          amount_cents: number | null
          basis: "fixed_cents" | "pct_of_deposit" | "pct_of_replacement"
          condition: "ok" | "damaged" | "lost"
          created_at: string
          id: string
          is_active: boolean
          label: string
          percent_bp: number | null
          sort_order: number
          store_id: string
          updated_at: string
        }
        Insert: {
          amount_cents?: number | null
          basis: "fixed_cents" | "pct_of_deposit" | "pct_of_replacement"
          condition: "ok" | "damaged" | "lost"
          created_at?: string
          id?: string
          is_active?: boolean
          label: string
          percent_bp?: number | null
          sort_order?: number
          store_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number | null
          basis?: "fixed_cents" | "pct_of_deposit" | "pct_of_replacement"
          condition?: "ok" | "damaged" | "lost"
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          percent_bp?: number | null
          sort_order?: number
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "damage_fee_tiers_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      deliveries: {
        Row: {
          booked_at: string | null
          created_at: string
          delivered_at: string | null
          destination_address: string | null
          fee_cents: number
          id: string
          order_id: string | null
          provider: "pep_paxi" | "aramex" | "courier_guy" | "own_delivery"
          status: "pending" | "booked" | "in_transit" | "delivered" | "failed"
          store_id: string
          tracking_reference: string | null
          transaction_id: string | null
          updated_at: string
        }
        Insert: {
          booked_at?: string | null
          created_at?: string
          delivered_at?: string | null
          destination_address?: string | null
          fee_cents: number
          id?: string
          order_id?: string | null
          provider: "pep_paxi" | "aramex" | "courier_guy" | "own_delivery"
          status?: "pending" | "booked" | "in_transit" | "delivered" | "failed"
          store_id: string
          tracking_reference?: string | null
          transaction_id?: string | null
          updated_at?: string
        }
        Update: {
          booked_at?: string | null
          created_at?: string
          delivered_at?: string | null
          destination_address?: string | null
          fee_cents?: number
          id?: string
          order_id?: string | null
          provider?: "pep_paxi" | "aramex" | "courier_guy" | "own_delivery"
          status?: "pending" | "booked" | "in_transit" | "delivered" | "failed"
          store_id?: string
          tracking_reference?: string | null
          transaction_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "institution_statements"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "deliveries_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_ledger: {
        Row: {
          amount_cents: number
          approved_by_staff_id: string | null
          event: "held" | "refunded" | "forfeited" | "applied_to_fee"
          hire_agreement_id: string
          hire_line_id: string | null
          hire_return_id: string | null
          id: string
          note: string | null
          occurred_at: string
          recorded_at: string
          staff_id: string | null
          store_id: string
          transaction_id: string | null
        }
        Insert: {
          amount_cents: number
          approved_by_staff_id?: string | null
          event: "held" | "refunded" | "forfeited" | "applied_to_fee"
          hire_agreement_id: string
          hire_line_id?: string | null
          hire_return_id?: string | null
          id?: string
          note?: string | null
          occurred_at: string
          recorded_at?: string
          staff_id?: string | null
          store_id: string
          transaction_id?: string | null
        }
        Update: {
          amount_cents?: number
          approved_by_staff_id?: string | null
          event?: "held" | "refunded" | "forfeited" | "applied_to_fee"
          hire_agreement_id?: string
          hire_line_id?: string | null
          hire_return_id?: string | null
          id?: string
          note?: string | null
          occurred_at?: string
          recorded_at?: string
          staff_id?: string | null
          store_id?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deposit_ledger_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_hire_agreement_id_fkey"
            columns: ["hire_agreement_id"]
            isOneToOne: false
            referencedRelation: "hire_agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_hire_line_id_fkey"
            columns: ["hire_line_id"]
            isOneToOne: false
            referencedRelation: "hire_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_hire_return_id_fkey"
            columns: ["hire_return_id"]
            isOneToOne: false
            referencedRelation: "hire_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "deposit_ledger_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      devices: {
        Row: {
          auth_user_id: string | null
          created_at: string
          device_code: string
          id: string
          is_active: boolean
          label: string
          last_seen_at: string | null
          last_sync_at: string | null
          store_id: string
          updated_at: string
        }
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          device_code: string
          id?: string
          is_active?: boolean
          label: string
          last_seen_at?: string | null
          last_sync_at?: string | null
          store_id: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          device_code?: string
          id?: string
          is_active?: boolean
          label?: string
          last_seen_at?: string | null
          last_sync_at?: string | null
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "devices_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      faculties: {
        Row: {
          colour_hex: string | null
          colour_name: string | null
          created_at: string
          id: string
          institution_id: string
          is_active: boolean
          name: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          colour_hex?: string | null
          colour_name?: string | null
          created_at?: string
          id?: string
          institution_id: string
          is_active?: boolean
          name: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          colour_hex?: string | null
          colour_name?: string | null
          created_at?: string
          id?: string
          institution_id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "faculties_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_agreements: {
        Row: {
          ceremony_date: string | null
          closed_at: string | null
          created_at: string
          customer_id: string
          deposit_remaining_cents: number
          due_date: string
          hire_policy_id: string
          hire_start: string
          id: string
          institution_id: string | null
          status:
            | "active"
            | "partially_returned"
            | "returned"
            | "overdue"
            | "written_off"
          store_id: string
          transaction_id: string
          updated_at: string
        }
        Insert: {
          ceremony_date?: string | null
          closed_at?: string | null
          created_at?: string
          customer_id: string
          deposit_remaining_cents?: number
          due_date: string
          hire_policy_id: string
          hire_start: string
          id?: string
          institution_id?: string | null
          status?:
            | "active"
            | "partially_returned"
            | "returned"
            | "overdue"
            | "written_off"
          store_id: string
          transaction_id: string
          updated_at?: string
        }
        Update: {
          ceremony_date?: string | null
          closed_at?: string | null
          created_at?: string
          customer_id?: string
          deposit_remaining_cents?: number
          due_date?: string
          hire_policy_id?: string
          hire_start?: string
          id?: string
          institution_id?: string | null
          status?:
            | "active"
            | "partially_returned"
            | "returned"
            | "overdue"
            | "written_off"
          store_id?: string
          transaction_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_agreements_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_agreements_hire_policy_id_fkey"
            columns: ["hire_policy_id"]
            isOneToOne: false
            referencedRelation: "hire_policies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_agreements_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_agreements_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_agreements_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_agreements_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "hire_agreements_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_lines: {
        Row: {
          created_at: string
          deposit_cents_per_unit: number
          due_date: string
          hire_agreement_id: string
          id: string
          qty_damaged: number
          qty_lost: number
          qty_out: number
          qty_returned: number
          store_id: string
          transaction_line_id: string | null
          updated_at: string
          variant_id: string
        }
        Insert: {
          created_at?: string
          deposit_cents_per_unit: number
          due_date: string
          hire_agreement_id: string
          id?: string
          qty_damaged?: number
          qty_lost?: number
          qty_out: number
          qty_returned?: number
          store_id: string
          transaction_line_id?: string | null
          updated_at?: string
          variant_id: string
        }
        Update: {
          created_at?: string
          deposit_cents_per_unit?: number
          due_date?: string
          hire_agreement_id?: string
          id?: string
          qty_damaged?: number
          qty_lost?: number
          qty_out?: number
          qty_returned?: number
          store_id?: string
          transaction_line_id?: string | null
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_lines_hire_agreement_id_fkey"
            columns: ["hire_agreement_id"]
            isOneToOne: false
            referencedRelation: "hire_agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_lines_transaction_line_id_fkey"
            columns: ["transaction_line_id"]
            isOneToOne: false
            referencedRelation: "transaction_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_policies: {
        Row: {
          created_at: string
          created_by_staff_id: string | null
          default_deposit_cents: number
          effective_from: string
          grace_period_days: number
          hire_period_days: number
          id: string
          late_fee_cents_per_day: number
          note: string | null
          store_id: string
        }
        Insert: {
          created_at?: string
          created_by_staff_id?: string | null
          default_deposit_cents: number
          effective_from: string
          grace_period_days?: number
          hire_period_days: number
          id?: string
          late_fee_cents_per_day: number
          note?: string | null
          store_id: string
        }
        Update: {
          created_at?: string
          created_by_staff_id?: string | null
          default_deposit_cents?: number
          effective_from?: string
          grace_period_days?: number
          hire_period_days?: number
          id?: string
          late_fee_cents_per_day?: number
          note?: string | null
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_policies_created_by_staff_id_fkey"
            columns: ["created_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_policies_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_return_line_events: {
        Row: {
          condition: "ok" | "damaged" | "lost"
          damage_fee_cents: number
          damage_fee_tier_id: string | null
          days_late: number
          hire_line_id: string
          hire_return_id: string
          id: string
          late_fee_cents: number
          note: string | null
          qty: number
          recorded_at: string
          store_id: string
        }
        Insert: {
          condition: "ok" | "damaged" | "lost"
          damage_fee_cents?: number
          damage_fee_tier_id?: string | null
          days_late?: number
          hire_line_id: string
          hire_return_id: string
          id?: string
          late_fee_cents?: number
          note?: string | null
          qty: number
          recorded_at?: string
          store_id: string
        }
        Update: {
          condition?: "ok" | "damaged" | "lost"
          damage_fee_cents?: number
          damage_fee_tier_id?: string | null
          days_late?: number
          hire_line_id?: string
          hire_return_id?: string
          id?: string
          late_fee_cents?: number
          note?: string | null
          qty?: number
          recorded_at?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hire_return_line_events_damage_fee_tier_id_fkey"
            columns: ["damage_fee_tier_id"]
            isOneToOne: false
            referencedRelation: "damage_fee_tiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_return_line_events_hire_line_id_fkey"
            columns: ["hire_line_id"]
            isOneToOne: false
            referencedRelation: "hire_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_return_line_events_hire_return_id_fkey"
            columns: ["hire_return_id"]
            isOneToOne: false
            referencedRelation: "hire_returns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_return_line_events_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      hire_returns: {
        Row: {
          hire_agreement_id: string
          id: string
          note: string | null
          occurred_at: string
          recorded_at: string
          staff_id: string
          store_id: string
          transaction_id: string | null
        }
        Insert: {
          hire_agreement_id: string
          id?: string
          note?: string | null
          occurred_at: string
          recorded_at?: string
          staff_id: string
          store_id: string
          transaction_id?: string | null
        }
        Update: {
          hire_agreement_id?: string
          id?: string
          note?: string | null
          occurred_at?: string
          recorded_at?: string
          staff_id?: string
          store_id?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hire_returns_hire_agreement_id_fkey"
            columns: ["hire_agreement_id"]
            isOneToOne: false
            referencedRelation: "hire_agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_returns_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_returns_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_returns_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hire_returns_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "hire_returns_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      institution_price_groups: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      institution_regalia_specs: {
        Row: {
          academic_level: string | null
          colour_codes: string | null
          created_at: string
          garment_type: string | null
          id: string
          institution_id: string
          qualification_code: string | null
          source: string | null
          spec_text: string
          updated_at: string
        }
        Insert: {
          academic_level?: string | null
          colour_codes?: string | null
          created_at?: string
          garment_type?: string | null
          id?: string
          institution_id: string
          qualification_code?: string | null
          source?: string | null
          spec_text: string
          updated_at?: string
        }
        Update: {
          academic_level?: string | null
          colour_codes?: string | null
          created_at?: string
          garment_type?: string | null
          id?: string
          institution_id?: string
          qualification_code?: string | null
          source?: string | null
          spec_text?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "institution_regalia_specs_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
        ]
      }
      institutions: {
        Row: {
          billing_address: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          id: string
          is_active: boolean
          is_custom: boolean
          name: string
          notes: string | null
          payment_terms_days: number
          price_group_id: string | null
          short_name: string | null
          store_id: string | null
          type:
            | "traditional_university"
            | "university_of_technology"
            | "comprehensive_university"
            | "private_college"
            | "tvet"
            | "school"
            | "preschool"
            | "church"
            | "other"
            | null
          updated_at: string
          vat_number: string | null
        }
        Insert: {
          billing_address?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_custom?: boolean
          name: string
          notes?: string | null
          payment_terms_days?: number
          price_group_id?: string | null
          short_name?: string | null
          store_id?: string | null
          type?:
            | "traditional_university"
            | "university_of_technology"
            | "comprehensive_university"
            | "private_college"
            | "tvet"
            | "school"
            | "preschool"
            | "church"
            | "other"
            | null
          updated_at?: string
          vat_number?: string | null
        }
        Update: {
          billing_address?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_custom?: boolean
          name?: string
          notes?: string | null
          payment_terms_days?: number
          price_group_id?: string | null
          short_name?: string | null
          store_id?: string | null
          type?:
            | "traditional_university"
            | "university_of_technology"
            | "comprehensive_university"
            | "private_college"
            | "tvet"
            | "school"
            | "preschool"
            | "church"
            | "other"
            | null
          updated_at?: string
          vat_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "institutions_price_group_id_fkey"
            columns: ["price_group_id"]
            isOneToOne: false
            referencedRelation: "institution_price_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "institutions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      lay_buy_policies: {
        Row: {
          created_at: string
          created_by_staff_id: string | null
          effective_from: string
          id: string
          minimum_deposit_cents: number | null
          note: string | null
          store_id: string
          term_days: number
        }
        Insert: {
          created_at?: string
          created_by_staff_id?: string | null
          effective_from?: string
          id?: string
          minimum_deposit_cents?: number | null
          note?: string | null
          store_id: string
          term_days: number
        }
        Update: {
          created_at?: string
          created_by_staff_id?: string | null
          effective_from?: string
          id?: string
          minimum_deposit_cents?: number | null
          note?: string | null
          store_id?: string
          term_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "lay_buy_policies_created_by_staff_id_fkey"
            columns: ["created_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lay_buy_policies_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      order_lines: {
        Row: {
          academic_level: string | null
          created_at: string
          custom_institution_name: string | null
          description: string | null
          faculty_id: string | null
          id: string
          institution_id: string | null
          line_total_cents: number | null
          order_id: string
          qty: number
          resolved_colour: string | null
          store_id: string
          unit_price_cents: number
          updated_at: string
          variant_id: string | null
        }
        Insert: {
          academic_level?: string | null
          created_at?: string
          custom_institution_name?: string | null
          description?: string | null
          faculty_id?: string | null
          id?: string
          institution_id?: string | null
          line_total_cents?: number | null
          order_id: string
          qty: number
          resolved_colour?: string | null
          store_id: string
          unit_price_cents: number
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          academic_level?: string | null
          created_at?: string
          custom_institution_name?: string | null
          description?: string | null
          faculty_id?: string | null
          id?: string
          institution_id?: string | null
          line_total_cents?: number | null
          order_id?: string
          qty?: number
          resolved_colour?: string | null
          store_id?: string
          unit_price_cents?: number
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_lines_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "institution_statements"
            referencedColumns: ["order_id"]
          },
          {
            foreignKeyName: "order_lines_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          balance_due_cents: number | null
          collected_transaction_id: string | null
          created_at: string
          customer_id: string | null
          deposit_paid_cents: number
          deposit_pct_bp: number | null
          discount_cents: number
          id: string
          institution_id: string | null
          payment_terms_days: number | null
          promised_date: string | null
          quote_total_cents: number
          reference: string
          staff_id: string | null
          status:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
          store_id: string
          type:
            | "custom_manufacture"
            | "courier_delivery"
            | "institution_bulk"
            | "lay_buy"
          updated_at: string
        }
        Insert: {
          balance_due_cents?: number | null
          collected_transaction_id?: string | null
          created_at?: string
          customer_id?: string | null
          deposit_paid_cents?: number
          deposit_pct_bp?: number | null
          discount_cents?: number
          id?: string
          institution_id?: string | null
          payment_terms_days?: number | null
          promised_date?: string | null
          quote_total_cents?: number
          reference: string
          staff_id?: string | null
          status?:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
          store_id: string
          type:
            | "custom_manufacture"
            | "courier_delivery"
            | "institution_bulk"
            | "lay_buy"
          updated_at?: string
        }
        Update: {
          balance_due_cents?: number | null
          collected_transaction_id?: string | null
          created_at?: string
          customer_id?: string | null
          deposit_paid_cents?: number
          deposit_pct_bp?: number | null
          discount_cents?: number
          id?: string
          institution_id?: string | null
          payment_terms_days?: number | null
          promised_date?: string | null
          quote_total_cents?: number
          reference?: string
          staff_id?: string | null
          status?:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
          store_id?: string
          type?:
            | "custom_manufacture"
            | "courier_delivery"
            | "institution_bulk"
            | "lay_buy"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_collected_transaction_id_fkey"
            columns: ["collected_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_collected_transaction_id_fkey"
            columns: ["collected_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "orders_collected_transaction_id_fkey"
            columns: ["collected_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      parked_sales: {
        Row: {
          cart: Json
          created_at: string
          device_id: string
          id: string
          label: string | null
          parked_at: string
          staff_id: string | null
          store_id: string
          updated_at: string
        }
        Insert: {
          cart: Json
          created_at?: string
          device_id: string
          id?: string
          label?: string | null
          parked_at: string
          staff_id?: string | null
          store_id: string
          updated_at?: string
        }
        Update: {
          cart?: Json
          created_at?: string
          device_id?: string
          id?: string
          label?: string | null
          parked_at?: string
          staff_id?: string | null
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "parked_sales_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parked_sales_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parked_sales_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_cents: number
          change_cents: number | null
          direction: "in" | "out"
          external_reference: string | null
          id: string
          method: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at: string
          recorded_at: string
          store_id: string
          tendered_cents: number | null
          transaction_id: string
        }
        Insert: {
          amount_cents: number
          change_cents?: number | null
          direction?: "in" | "out"
          external_reference?: string | null
          id?: string
          method: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at: string
          recorded_at?: string
          store_id: string
          tendered_cents?: number | null
          transaction_id: string
        }
        Update: {
          amount_cents?: number
          change_cents?: number | null
          direction?: "in" | "out"
          external_reference?: string | null
          id?: string
          method?: "cash" | "card" | "eft" | "deposit_applied" | "account"
          occurred_at?: string
          recorded_at?: string
          store_id?: string
          tendered_cents?: number | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "payments_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_item_tiers: {
        Row: {
          created_at: string
          id: string
          min_qty: number
          price_list_item_id: string
          sale_price_cents: number | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          min_qty: number
          price_list_item_id: string
          sale_price_cents?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          min_qty?: number
          price_list_item_id?: string
          sale_price_cents?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_item_tiers_price_list_item_id_fkey"
            columns: ["price_list_item_id"]
            isOneToOne: false
            referencedRelation: "price_list_items"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_items: {
        Row: {
          created_at: string
          deposit_cents: number | null
          hire_price_cents: number | null
          id: string
          price_list_id: string
          sale_price_cents: number | null
          store_id: string | null
          updated_at: string
          variant_id: string
        }
        Insert: {
          created_at?: string
          deposit_cents?: number | null
          hire_price_cents?: number | null
          id?: string
          price_list_id: string
          sale_price_cents?: number | null
          store_id?: string | null
          updated_at?: string
          variant_id: string
        }
        Update: {
          created_at?: string
          deposit_cents?: number | null
          hire_price_cents?: number | null
          id?: string
          price_list_id?: string
          sale_price_cents?: number | null
          store_id?: string | null
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_items_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_list_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      price_list_scopes: {
        Row: {
          created_at: string
          id: string
          price_list_id: string
          scope_id: string | null
          scope_type: "global" | "institution_group" | "institution"
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          price_list_id: string
          scope_id?: string | null
          scope_type: "global" | "institution_group" | "institution"
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          price_list_id?: string
          scope_id?: string | null
          scope_type?: "global" | "institution_group" | "institution"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_list_scopes_price_list_id_fkey"
            columns: ["price_list_id"]
            isOneToOne: false
            referencedRelation: "price_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      price_lists: {
        Row: {
          created_at: string
          effective_from: string
          effective_to: string | null
          id: string
          institution_id: string | null
          is_active: boolean
          name: string
          store_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          institution_id?: string | null
          is_active?: boolean
          name: string
          store_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          institution_id?: string | null
          is_active?: boolean
          name?: string
          store_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_lists_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_lists_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          academic_level: string | null
          colour: string | null
          created_at: string
          deposit_cents: number | null
          fabric: string | null
          faculty_id: string | null
          garment_type:
            | "gown"
            | "cap"
            | "hood"
            | "sash"
            | "belt"
            | "bib"
            | "tassel"
            | "bonnet"
            | "tam"
            | "stole"
            | "set"
            | null
          hire_price_cents: number | null
          hood_style:
            | "plain"
            | "one_cord"
            | "two_cords"
            | "v_shape"
            | "petersham"
            | null
          id: string
          image_path: string | null
          institution_id: string | null
          is_active: boolean
          is_made_to_order: boolean
          is_stock_tracked: boolean
          product_id: string
          reorder_point: number
          replacement_value_cents: number | null
          sale_price_cents: number | null
          size: string | null
          sku: string | null
          store_id: string | null
          trim: "none" | "silver" | "gold" | "pipping" | "lined" | null
          type: string | null
          updated_at: string
        }
        Insert: {
          academic_level?: string | null
          colour?: string | null
          created_at?: string
          deposit_cents?: number | null
          fabric?: string | null
          faculty_id?: string | null
          garment_type?:
            | "gown"
            | "cap"
            | "hood"
            | "sash"
            | "belt"
            | "bib"
            | "tassel"
            | "bonnet"
            | "tam"
            | "stole"
            | "set"
            | null
          hire_price_cents?: number | null
          hood_style?:
            | "plain"
            | "one_cord"
            | "two_cords"
            | "v_shape"
            | "petersham"
            | null
          id?: string
          image_path?: string | null
          institution_id?: string | null
          is_active?: boolean
          is_made_to_order?: boolean
          is_stock_tracked?: boolean
          product_id: string
          reorder_point?: number
          replacement_value_cents?: number | null
          sale_price_cents?: number | null
          size?: string | null
          sku?: string | null
          store_id?: string | null
          trim?: "none" | "silver" | "gold" | "pipping" | "lined" | null
          type?: string | null
          updated_at?: string
        }
        Update: {
          academic_level?: string | null
          colour?: string | null
          created_at?: string
          deposit_cents?: number | null
          fabric?: string | null
          faculty_id?: string | null
          garment_type?:
            | "gown"
            | "cap"
            | "hood"
            | "sash"
            | "belt"
            | "bib"
            | "tassel"
            | "bonnet"
            | "tam"
            | "stole"
            | "set"
            | null
          hire_price_cents?: number | null
          hood_style?:
            | "plain"
            | "one_cord"
            | "two_cords"
            | "v_shape"
            | "petersham"
            | null
          id?: string
          image_path?: string | null
          institution_id?: string | null
          is_active?: boolean
          is_made_to_order?: boolean
          is_stock_tracked?: boolean
          product_id?: string
          reorder_point?: number
          replacement_value_cents?: number | null
          sale_price_cents?: number | null
          size?: string | null
          sku?: string | null
          store_id?: string | null
          trim?: "none" | "silver" | "gold" | "pipping" | "lined" | null
          type?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category_id: string | null
          created_at: string
          description: string | null
          id: string
          image_path: string | null
          is_active: boolean
          is_hireable: boolean
          is_pinned: boolean
          is_sellable: boolean
          name: string
          sort_order: number
          store_id: string | null
          tax_class: "standard" | "zero_rated" | "exempt"
          updated_at: string
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          is_hireable?: boolean
          is_pinned?: boolean
          is_sellable?: boolean
          name: string
          sort_order?: number
          store_id?: string | null
          tax_class?: "standard" | "zero_rated" | "exempt"
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_path?: string | null
          is_active?: boolean
          is_hireable?: boolean
          is_pinned?: boolean
          is_sellable?: boolean
          name?: string
          sort_order?: number
          store_id?: string | null
          tax_class?: "standard" | "zero_rated" | "exempt"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      reservation_lines: {
        Row: {
          created_at: string
          id: string
          qty: number
          reservation_id: string
          store_id: string
          variant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          qty: number
          reservation_id: string
          store_id: string
          variant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          qty?: number
          reservation_id?: string
          store_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservation_lines_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservation_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      reservations: {
        Row: {
          collection_date: string
          converted_transaction_id: string | null
          created_at: string
          customer_id: string
          expires_at: string
          id: string
          note: string | null
          staff_id: string | null
          status: "active" | "converted" | "cancelled" | "expired"
          store_id: string
          updated_at: string
        }
        Insert: {
          collection_date: string
          converted_transaction_id?: string | null
          created_at?: string
          customer_id: string
          expires_at: string
          id?: string
          note?: string | null
          staff_id?: string | null
          status?: "active" | "converted" | "cancelled" | "expired"
          store_id: string
          updated_at?: string
        }
        Update: {
          collection_date?: string
          converted_transaction_id?: string | null
          created_at?: string
          customer_id?: string
          expires_at?: string
          id?: string
          note?: string | null
          staff_id?: string | null
          status?: "active" | "converted" | "cancelled" | "expired"
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_converted_transaction_id_fkey"
            columns: ["converted_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_converted_transaction_id_fkey"
            columns: ["converted_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "reservations_converted_transaction_id_fkey"
            columns: ["converted_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reservations_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          key: string
          store_id: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          store_id: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          store_id?: string
          updated_at?: string
          value?: Json
        }
        Relationships: [
          {
            foreignKeyName: "settings_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          approved_by_staff_id: string | null
          closed_at: string | null
          closed_by_staff_id: string | null
          counted_cash_cents: number | null
          device_id: string
          expected_cash_cents: number | null
          id: string
          note: string | null
          opened_at: string
          opened_by_staff_id: string
          opening_float_cents: number
          recorded_at: string
          status: "open" | "closed"
          store_id: string
          variance_cents: number | null
        }
        Insert: {
          approved_by_staff_id?: string | null
          closed_at?: string | null
          closed_by_staff_id?: string | null
          counted_cash_cents?: number | null
          device_id: string
          expected_cash_cents?: number | null
          id?: string
          note?: string | null
          opened_at: string
          opened_by_staff_id: string
          opening_float_cents: number
          recorded_at?: string
          status?: "open" | "closed"
          store_id: string
          variance_cents?: number | null
        }
        Update: {
          approved_by_staff_id?: string | null
          closed_at?: string | null
          closed_by_staff_id?: string | null
          counted_cash_cents?: number | null
          device_id?: string
          expected_cash_cents?: number | null
          id?: string
          note?: string | null
          opened_at?: string
          opened_by_staff_id?: string
          opening_float_cents?: number
          recorded_at?: string
          status?: "open" | "closed"
          store_id?: string
          variance_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "shifts_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_closed_by_staff_id_fkey"
            columns: ["closed_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_opened_by_staff_id_fkey"
            columns: ["opened_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          auth_user_id: string | null
          created_at: string
          full_name: string
          id: string
          is_active: boolean
          pin_hash: string | null
          role: "owner" | "manager" | "cashier"
          store_id: string
          updated_at: string
        }
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          full_name: string
          id?: string
          is_active?: boolean
          pin_hash?: string | null
          role: "owner" | "manager" | "cashier"
          store_id: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          full_name?: string
          id?: string
          is_active?: boolean
          pin_hash?: string | null
          role?: "owner" | "manager" | "cashier"
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_levels: {
        Row: {
          qty_available: number | null
          qty_on_hand: number
          qty_on_hire: number
          qty_reserved: number
          store_id: string
          updated_at: string
          variant_id: string
        }
        Insert: {
          qty_available?: number | null
          qty_on_hand?: number
          qty_on_hire?: number
          qty_reserved?: number
          store_id: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          qty_available?: number | null
          qty_on_hand?: number
          qty_on_hire?: number
          qty_reserved?: number
          store_id?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_levels_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_levels_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          device_id: string | null
          id: string
          note: string | null
          occurred_at: string
          qty_delta: number
          reason:
            | "received"
            | "sold"
            | "sale_return"
            | "hire_out"
            | "hire_return"
            | "cleaning_in"
            | "cleaning_out"
            | "adjustment"
            | "write_off"
            | "stocktake"
            | "reservation_hold"
            | "reservation_release"
            | "void_reversal"
            | "transfer_out"
            | "transfer_in"
          recorded_at: string
          source_id: string | null
          source_table: string | null
          staff_id: string | null
          store_id: string
          variant_id: string
        }
        Insert: {
          device_id?: string | null
          id?: string
          note?: string | null
          occurred_at: string
          qty_delta: number
          reason:
            | "received"
            | "sold"
            | "sale_return"
            | "hire_out"
            | "hire_return"
            | "cleaning_in"
            | "cleaning_out"
            | "adjustment"
            | "write_off"
            | "stocktake"
            | "reservation_hold"
            | "reservation_release"
            | "void_reversal"
            | "transfer_out"
            | "transfer_in"
          recorded_at?: string
          source_id?: string | null
          source_table?: string | null
          staff_id?: string | null
          store_id: string
          variant_id: string
        }
        Update: {
          device_id?: string | null
          id?: string
          note?: string | null
          occurred_at?: string
          qty_delta?: number
          reason?:
            | "received"
            | "sold"
            | "sale_return"
            | "hire_out"
            | "hire_return"
            | "cleaning_in"
            | "cleaning_out"
            | "adjustment"
            | "write_off"
            | "stocktake"
            | "reservation_hold"
            | "reservation_release"
            | "void_reversal"
            | "transfer_out"
            | "transfer_in"
          recorded_at?: string
          source_id?: string | null
          source_table?: string | null
          staff_id?: string | null
          store_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfer_lines: {
        Row: {
          created_at: string
          id: string
          qty_received: number | null
          qty_sent: number
          store_id: string
          transfer_id: string
          updated_at: string
          variant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          qty_received?: number | null
          qty_sent: number
          store_id: string
          transfer_id: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          qty_received?: number | null
          qty_sent?: number
          store_id?: string
          transfer_id?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfer_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_lines_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "stock_transfers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfer_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_transfers: {
        Row: {
          cancelled_at: string | null
          created_at: string
          id: string
          note: string | null
          received_at: string | null
          received_by_staff_id: string | null
          reference: string
          sent_at: string
          sent_by_staff_id: string | null
          status: "sent" | "received" | "cancelled"
          store_id: string
          to_store_id: string
          updated_at: string
        }
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          received_at?: string | null
          received_by_staff_id?: string | null
          reference: string
          sent_at: string
          sent_by_staff_id?: string | null
          status?: "sent" | "received" | "cancelled"
          store_id: string
          to_store_id: string
          updated_at?: string
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          received_at?: string | null
          received_by_staff_id?: string | null
          reference?: string
          sent_at?: string
          sent_by_staff_id?: string | null
          status?: "sent" | "received" | "cancelled"
          store_id?: string
          to_store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transfers_received_by_staff_id_fkey"
            columns: ["received_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_sent_by_staff_id_fkey"
            columns: ["sent_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transfers_to_store_id_fkey"
            columns: ["to_store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      stocktake_lines: {
        Row: {
          created_at: string
          id: string
          note: string | null
          qty_counted: number | null
          qty_expected: number
          stocktake_id: string
          store_id: string
          updated_at: string
          variance: number | null
          variant_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          note?: string | null
          qty_counted?: number | null
          qty_expected: number
          stocktake_id: string
          store_id: string
          updated_at?: string
          variance?: number | null
          variant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          note?: string | null
          qty_counted?: number | null
          qty_expected?: number
          stocktake_id?: string
          store_id?: string
          updated_at?: string
          variance?: number | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stocktake_lines_stocktake_id_fkey"
            columns: ["stocktake_id"]
            isOneToOne: false
            referencedRelation: "stocktakes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktake_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktake_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      stocktakes: {
        Row: {
          approved_at: string | null
          approved_by_staff_id: string | null
          created_at: string
          id: string
          note: string | null
          reference: string
          started_at: string
          started_by_staff_id: string | null
          status: "draft" | "counted" | "approved" | "cancelled"
          store_id: string
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          approved_by_staff_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          reference: string
          started_at?: string
          started_by_staff_id?: string | null
          status?: "draft" | "counted" | "approved" | "cancelled"
          store_id: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by_staff_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          reference?: string
          started_at?: string
          started_by_staff_id?: string | null
          status?: "draft" | "counted" | "approved" | "cancelled"
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stocktakes_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktakes_started_by_staff_id_fkey"
            columns: ["started_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stocktakes_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      stores: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          city: string | null
          created_at: string
          currency_code: string
          email: string | null
          id: string
          is_active: boolean
          is_vat_registered: boolean
          legal_name: string | null
          logo_data_uri: string | null
          phone_landline: string | null
          phone_mobile: string | null
          postal_code: string | null
          receipt_footer: string | null
          registration_number: string | null
          timezone: string
          trading_name: string
          updated_at: string
          vat_number: string | null
          vat_rate_bp: number
          website: string | null
        }
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          created_at?: string
          currency_code?: string
          email?: string | null
          id?: string
          is_active?: boolean
          is_vat_registered?: boolean
          legal_name?: string | null
          logo_data_uri?: string | null
          phone_landline?: string | null
          phone_mobile?: string | null
          postal_code?: string | null
          receipt_footer?: string | null
          registration_number?: string | null
          timezone?: string
          trading_name: string
          updated_at?: string
          vat_number?: string | null
          vat_rate_bp?: number
          website?: string | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          city?: string | null
          created_at?: string
          currency_code?: string
          email?: string | null
          id?: string
          is_active?: boolean
          is_vat_registered?: boolean
          legal_name?: string | null
          logo_data_uri?: string | null
          phone_landline?: string | null
          phone_mobile?: string | null
          postal_code?: string | null
          receipt_footer?: string | null
          registration_number?: string | null
          timezone?: string
          trading_name?: string
          updated_at?: string
          vat_number?: string | null
          vat_rate_bp?: number
          website?: string | null
        }
        Relationships: []
      }
      transaction_lines: {
        Row: {
          academic_level: string | null
          custom_institution_name: string | null
          description: string | null
          discount_cents: number
          faculty_id: string | null
          fee_kind: "late" | "damage" | "loss" | "delivery" | "other" | null
          id: string
          institution_id: string | null
          line_total_cents: number | null
          line_type: "sale" | "hire" | "deposit" | "fee" | "delivery"
          qty: number
          recorded_at: string
          resolved_colour: string | null
          sort_order: number
          store_id: string
          tax_cents: number
          tax_class: "standard" | "zero_rated" | "exempt"
          transaction_id: string
          unit_price_cents: number
          variant_id: string | null
        }
        Insert: {
          academic_level?: string | null
          custom_institution_name?: string | null
          description?: string | null
          discount_cents?: number
          faculty_id?: string | null
          fee_kind?: "late" | "damage" | "loss" | "delivery" | "other" | null
          id?: string
          institution_id?: string | null
          line_total_cents?: number | null
          line_type: "sale" | "hire" | "deposit" | "fee" | "delivery"
          qty: number
          recorded_at?: string
          resolved_colour?: string | null
          sort_order?: number
          store_id: string
          tax_cents?: number
          tax_class?: "standard" | "zero_rated" | "exempt"
          transaction_id: string
          unit_price_cents: number
          variant_id?: string | null
        }
        Update: {
          academic_level?: string | null
          custom_institution_name?: string | null
          description?: string | null
          discount_cents?: number
          faculty_id?: string | null
          fee_kind?: "late" | "damage" | "loss" | "delivery" | "other" | null
          id?: string
          institution_id?: string | null
          line_total_cents?: number | null
          line_type?: "sale" | "hire" | "deposit" | "fee" | "delivery"
          qty?: number
          recorded_at?: string
          resolved_colour?: string | null
          sort_order?: number
          store_id?: string
          tax_cents?: number
          tax_class?: "standard" | "zero_rated" | "exempt"
          transaction_id?: string
          unit_price_cents?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transaction_lines_faculty_id_fkey"
            columns: ["faculty_id"]
            isOneToOne: false
            referencedRelation: "faculties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_lines_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_lines_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_lines_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_lines_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "transaction_lines_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_lines_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          approved_by_staff_id: string | null
          customer_id: string | null
          deposit_total_cents: number
          device_id: string
          device_reference: string
          discount_cents: number
          id: string
          occurred_at: string
          recorded_at: string
          reverses_transaction_id: string | null
          server_invoice_no: number | null
          shift_id: string | null
          staff_id: string
          store_id: string
          subtotal_cents: number
          tax_cents: number
          total_cents: number
          type: "sale" | "hire" | "mixed" | "return" | "refund" | "void"
          void_reason: string | null
        }
        Insert: {
          approved_by_staff_id?: string | null
          customer_id?: string | null
          deposit_total_cents?: number
          device_id: string
          device_reference: string
          discount_cents?: number
          id?: string
          occurred_at: string
          recorded_at?: string
          reverses_transaction_id?: string | null
          server_invoice_no?: number | null
          shift_id?: string | null
          staff_id: string
          store_id: string
          subtotal_cents?: number
          tax_cents?: number
          total_cents?: number
          type: "sale" | "hire" | "mixed" | "return" | "refund" | "void"
          void_reason?: string | null
        }
        Update: {
          approved_by_staff_id?: string | null
          customer_id?: string | null
          deposit_total_cents?: number
          device_id?: string
          device_reference?: string
          discount_cents?: number
          id?: string
          occurred_at?: string
          recorded_at?: string
          reverses_transaction_id?: string | null
          server_invoice_no?: number | null
          shift_id?: string | null
          staff_id?: string
          store_id?: string
          subtotal_cents?: number
          tax_cents?: number
          total_cents?: number
          type?: "sale" | "hire" | "mixed" | "return" | "refund" | "void"
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      deposit_balances: {
        Row: {
          applied_to_fee_cents: number | null
          balance_cents: number | null
          forfeited_cents: number | null
          held_cents: number | null
          hire_agreement_id: string | null
          refunded_cents: number | null
          store_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "deposit_ledger_hire_agreement_id_fkey"
            columns: ["hire_agreement_id"]
            isOneToOne: false
            referencedRelation: "hire_agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_ledger_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      institution_statements: {
        Row: {
          balance_due_cents: number | null
          deposit_paid_cents: number | null
          due_at: string | null
          institution_id: string | null
          invoiced_at: string | null
          order_id: string | null
          payment_terms_days: number | null
          quote_total_cents: number | null
          reference: string | null
          status:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
            | null
          store_id: string | null
        }
        Insert: {
          balance_due_cents?: number | null
          deposit_paid_cents?: number | null
          due_at?: never
          institution_id?: string | null
          invoiced_at?: string | null
          order_id?: string | null
          payment_terms_days?: number | null
          quote_total_cents?: number | null
          reference?: string | null
          status?:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
            | null
          store_id?: string | null
        }
        Update: {
          balance_due_cents?: number | null
          deposit_paid_cents?: number | null
          due_at?: never
          institution_id?: string | null
          invoiced_at?: string | null
          order_id?: string | null
          payment_terms_days?: number | null
          quote_total_cents?: number | null
          reference?: string | null
          status?:
            | "quoted"
            | "confirmed"
            | "in_production"
            | "ready"
            | "collected"
            | "dispatched"
            | "completed"
            | "cancelled"
            | null
          store_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_institution_id_fkey"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      transaction_state: {
        Row: {
          approved_by_staff_id: string | null
          customer_id: string | null
          deposit_total_cents: number | null
          device_id: string | null
          device_reference: string | null
          discount_cents: number | null
          id: string | null
          occurred_at: string | null
          recorded_at: string | null
          reverses_transaction_id: string | null
          server_invoice_no: number | null
          shift_id: string | null
          staff_id: string | null
          state: "parked" | "completed" | "voided" | null
          store_id: string | null
          subtotal_cents: number | null
          tax_cents: number | null
          total_cents: number | null
          type: "sale" | "hire" | "mixed" | "return" | "refund" | "void" | null
          void_reason: string | null
          voided_at: string | null
          voided_by_transaction_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_approved_by_staff_id_fkey"
            columns: ["approved_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transaction_state"
            referencedColumns: ["voided_by_transaction_id"]
          },
          {
            foreignKeyName: "transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      apply_mutation_batch: { Args: { p_mutations: Json }; Returns: undefined }
      assert_all_tables_have_rls: { Args: never; Returns: string[] }
      receive_stock_transfer: {
        Args: { p_lines: Json; p_transfer_id: string }
        Returns: undefined
      }
      send_stock_transfer: {
        Args: {
          p_lines: Json
          p_note: string
          p_reference: string
          p_to_store_id: string
        }
        Returns: string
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
  public: {
    Enums: {},
  },
} as const
