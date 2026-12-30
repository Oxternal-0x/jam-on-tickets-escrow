export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          id: string;
          ip_hash: string | null;
          metadata: Json;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          id?: string;
          ip_hash?: string | null;
          metadata?: Json;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          id?: string;
          ip_hash?: string | null;
          metadata?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_profiles_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      conversation_reads: {
        Row: {
          conversation_id: string;
          last_read_at: string;
          user_id: string;
        };
        Insert: {
          conversation_id: string;
          last_read_at?: string;
          user_id: string;
        };
        Update: {
          conversation_id?: string;
          last_read_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversation_reads_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      conversations: {
        Row: {
          created_at: string;
          id: string;
          transaction_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          transaction_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversations_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: true;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      disputes: {
        Row: {
          assigned_to: string | null;
          category: string | null;
          description: string | null;
          desired_outcome: string | null;
          evidence: Json;
          id: string;
          opened_at: string;
          opened_by: string;
          reason: string;
          refund_amount: number | null;
          requested_amount: number | null;
          resolution: string | null;
          resolution_type: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          status: Database["public"]["Enums"]["dispute_status"];
          transaction_id: string;
        };
        Insert: {
          assigned_to?: string | null;
          category?: string | null;
          description?: string | null;
          desired_outcome?: string | null;
          evidence?: Json;
          id?: string;
          opened_at?: string;
          opened_by: string;
          reason: string;
          refund_amount?: number | null;
          requested_amount?: number | null;
          resolution?: string | null;
          resolution_type?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database["public"]["Enums"]["dispute_status"];
          transaction_id: string;
        };
        Update: {
          assigned_to?: string | null;
          category?: string | null;
          description?: string | null;
          desired_outcome?: string | null;
          evidence?: Json;
          id?: string;
          opened_at?: string;
          opened_by?: string;
          reason?: string;
          refund_amount?: number | null;
          requested_amount?: number | null;
          resolution?: string | null;
          resolution_type?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database["public"]["Enums"]["dispute_status"];
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "disputes_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      event_requests: {
        Row: {
          city: string | null;
          created_at: string;
          created_event_id: string | null;
          duplicate_of_event_id: string | null;
          external_url: string | null;
          id: string;
          moderation_reason: string | null;
          notes: string | null;
          performer: string | null;
          requester_id: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          staff_notes: string | null;
          starts_at: string | null;
          state: string | null;
          status: string;
          title: string;
          updated_at: string;
          venue_name: string | null;
        };
        Insert: {
          city?: string | null;
          created_at?: string;
          created_event_id?: string | null;
          duplicate_of_event_id?: string | null;
          external_url?: string | null;
          id?: string;
          moderation_reason?: string | null;
          notes?: string | null;
          performer?: string | null;
          requester_id: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          staff_notes?: string | null;
          starts_at?: string | null;
          state?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
          venue_name?: string | null;
        };
        Update: {
          city?: string | null;
          created_at?: string;
          created_event_id?: string | null;
          duplicate_of_event_id?: string | null;
          external_url?: string | null;
          id?: string;
          moderation_reason?: string | null;
          notes?: string | null;
          performer?: string | null;
          requester_id?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          staff_notes?: string | null;
          starts_at?: string | null;
          state?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
          venue_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "event_requests_created_event_id_fkey";
            columns: ["created_event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_requests_duplicate_of_event_id_fkey";
            columns: ["duplicate_of_event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "event_requests_requester_id_profiles_fkey";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      event_sync_runs: {
        Row: {
          error: string | null;
          events_upserted: number;
          finished_at: string | null;
          id: string;
          pages_fetched: number;
          params: Json;
          source: string;
          started_at: string;
          status: string;
          triggered_by: string | null;
          venues_upserted: number;
        };
        Insert: {
          error?: string | null;
          events_upserted?: number;
          finished_at?: string | null;
          id?: string;
          pages_fetched?: number;
          params?: Json;
          source: string;
          started_at?: string;
          status?: string;
          triggered_by?: string | null;
          venues_upserted?: number;
        };
        Update: {
          error?: string | null;
          events_upserted?: number;
          finished_at?: string | null;
          id?: string;
          pages_fetched?: number;
          params?: Json;
          source?: string;
          started_at?: string;
          status?: string;
          triggered_by?: string | null;
          venues_upserted?: number;
        };
        Relationships: [];
      };
      events: {
        Row: {
          category: string;
          classification: string | null;
          created_at: string;
          description: string | null;
          ends_at: string | null;
          event_url: string | null;
          external_event_id: string | null;
          id: string;
          image_url: string | null;
          last_synced_at: string | null;
          max_price_official: number | null;
          min_price_official: number | null;
          official_currency: string | null;
          performer: string | null;
          promoter: string | null;
          provider: string;
          provider_event_id: string | null;
          raw: Json | null;
          sales_end_at: string | null;
          sales_start_at: string | null;
          search_tsv: unknown;
          source: string | null;
          starts_at: string;
          status: Database["public"]["Enums"]["event_status"];
          subgenre: string | null;
          title: string;
          updated_at: string;
          venue_id: string;
        };
        Insert: {
          category: string;
          classification?: string | null;
          created_at?: string;
          description?: string | null;
          ends_at?: string | null;
          event_url?: string | null;
          external_event_id?: string | null;
          id?: string;
          image_url?: string | null;
          last_synced_at?: string | null;
          max_price_official?: number | null;
          min_price_official?: number | null;
          official_currency?: string | null;
          performer?: string | null;
          promoter?: string | null;
          provider?: string;
          provider_event_id?: string | null;
          raw?: Json | null;
          sales_end_at?: string | null;
          sales_start_at?: string | null;
          search_tsv?: unknown;
          source?: string | null;
          starts_at: string;
          status?: Database["public"]["Enums"]["event_status"];
          subgenre?: string | null;
          title: string;
          updated_at?: string;
          venue_id: string;
        };
        Update: {
          category?: string;
          classification?: string | null;
          created_at?: string;
          description?: string | null;
          ends_at?: string | null;
          event_url?: string | null;
          external_event_id?: string | null;
          id?: string;
          image_url?: string | null;
          last_synced_at?: string | null;
          max_price_official?: number | null;
          min_price_official?: number | null;
          official_currency?: string | null;
          performer?: string | null;
          promoter?: string | null;
          provider?: string;
          provider_event_id?: string | null;
          raw?: Json | null;
          sales_end_at?: string | null;
          sales_start_at?: string | null;
          search_tsv?: unknown;
          source?: string | null;
          starts_at?: string;
          status?: Database["public"]["Enums"]["event_status"];
          subgenre?: string | null;
          title?: string;
          updated_at?: string;
          venue_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "events_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
        ];
      };
      fulfillment_job_events: {
        Row: {
          created_at: string;
          detail: Json;
          from_state: string | null;
          id: string;
          job_id: string;
          source: string;
          to_state: string;
        };
        Insert: {
          created_at?: string;
          detail?: Json;
          from_state?: string | null;
          id?: string;
          job_id: string;
          source: string;
          to_state: string;
        };
        Update: {
          created_at?: string;
          detail?: Json;
          from_state?: string | null;
          id?: string;
          job_id?: string;
          source?: string;
          to_state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fulfillment_job_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "fulfillment_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      fulfillment_jobs: {
        Row: {
          attempt_count: number;
          buyer_id: string;
          created_at: string;
          delivered_at: string | null;
          delivery_evidence: Json | null;
          delivery_provenance: string | null;
          deposit_tx_hash: string;
          id: string;
          idempotency_key: string;
          inventory_evidence: Json | null;
          inventory_verified_at: string | null;
          last_error: string | null;
          lease_until: string | null;
          listing_id: string;
          max_attempts: number;
          mode: string;
          needs_reconciliation: boolean;
          next_attempt_at: string;
          provider: string;
          provider_transfer_id: string | null;
          recipient_binding: Json | null;
          recipient_bound_at: string | null;
          seller_id: string;
          state: string;
          transaction_id: string;
          updated_at: string;
        };
        Insert: {
          attempt_count?: number;
          buyer_id: string;
          created_at?: string;
          delivered_at?: string | null;
          delivery_evidence?: Json | null;
          delivery_provenance?: string | null;
          deposit_tx_hash: string;
          id?: string;
          idempotency_key: string;
          inventory_evidence?: Json | null;
          inventory_verified_at?: string | null;
          last_error?: string | null;
          lease_until?: string | null;
          listing_id: string;
          max_attempts?: number;
          mode: string;
          needs_reconciliation?: boolean;
          next_attempt_at?: string;
          provider: string;
          provider_transfer_id?: string | null;
          recipient_binding?: Json | null;
          recipient_bound_at?: string | null;
          seller_id: string;
          state?: string;
          transaction_id: string;
          updated_at?: string;
        };
        Update: {
          attempt_count?: number;
          buyer_id?: string;
          created_at?: string;
          delivered_at?: string | null;
          delivery_evidence?: Json | null;
          delivery_provenance?: string | null;
          deposit_tx_hash?: string;
          id?: string;
          idempotency_key?: string;
          inventory_evidence?: Json | null;
          inventory_verified_at?: string | null;
          last_error?: string | null;
          lease_until?: string | null;
          listing_id?: string;
          max_attempts?: number;
          mode?: string;
          needs_reconciliation?: boolean;
          next_attempt_at?: string;
          provider?: string;
          provider_transfer_id?: string | null;
          recipient_binding?: Json | null;
          recipient_bound_at?: string | null;
          seller_id?: string;
          state?: string;
          transaction_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fulfillment_jobs_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fulfillment_jobs_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: true;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      fulfillment_webhook_events: {
        Row: {
          id: string;
          job_id: string | null;
          payload: Json;
          processed_at: string | null;
          processing_error: string | null;
          provider: string;
          provider_event_id: string;
          received_at: string;
        };
        Insert: {
          id?: string;
          job_id?: string | null;
          payload: Json;
          processed_at?: string | null;
          processing_error?: string | null;
          provider: string;
          provider_event_id: string;
          received_at?: string;
        };
        Update: {
          id?: string;
          job_id?: string | null;
          payload?: Json;
          processed_at?: string | null;
          processing_error?: string | null;
          provider?: string;
          provider_event_id?: string;
          received_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fulfillment_webhook_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "fulfillment_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      listing_evidence: {
        Row: {
          created_at: string;
          file_type: string | null;
          id: string;
          listing_id: string;
          review_notes: string | null;
          review_status: Database["public"]["Enums"]["evidence_review_status"];
          reviewed_at: string | null;
          reviewer_id: string | null;
          storage_path: string;
          uploader_id: string;
        };
        Insert: {
          created_at?: string;
          file_type?: string | null;
          id?: string;
          listing_id: string;
          review_notes?: string | null;
          review_status?: Database["public"]["Enums"]["evidence_review_status"];
          reviewed_at?: string | null;
          reviewer_id?: string | null;
          storage_path: string;
          uploader_id: string;
        };
        Update: {
          created_at?: string;
          file_type?: string | null;
          id?: string;
          listing_id?: string;
          review_notes?: string | null;
          review_status?: Database["public"]["Enums"]["evidence_review_status"];
          reviewed_at?: string | null;
          reviewer_id?: string | null;
          storage_path?: string;
          uploader_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listing_evidence_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
        ];
      };
      listings: {
        Row: {
          accessibility_seating: boolean;
          buyer_fee: number;
          cancelled_at: string | null;
          created_at: string;
          currency: string;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          event_id: string;
          expires_at: string | null;
          general_admission: boolean;
          id: string;
          info_requested_at: string | null;
          instant_delivery: boolean;
          moderation_reason: string | null;
          original_provider: string | null;
          price_per_ticket: number;
          published_at: string | null;
          quantity_available: number;
          quantity_total: number;
          restrictions: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          row: string | null;
          seat_end: string | null;
          seat_start: string | null;
          section: string | null;
          seller_fee: number;
          seller_id: string;
          seller_notes: string | null;
          staff_notes: string | null;
          status: Database["public"]["Enums"]["listing_status"];
          submitted_at: string | null;
          ticket_type: string | null;
          title: string | null;
          updated_at: string;
          verification_status: string;
        };
        Insert: {
          accessibility_seating?: boolean;
          buyer_fee?: number;
          cancelled_at?: string | null;
          created_at?: string;
          currency?: string;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          event_id: string;
          expires_at?: string | null;
          general_admission?: boolean;
          id?: string;
          info_requested_at?: string | null;
          instant_delivery?: boolean;
          moderation_reason?: string | null;
          original_provider?: string | null;
          price_per_ticket: number;
          published_at?: string | null;
          quantity_available: number;
          quantity_total: number;
          restrictions?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          row?: string | null;
          seat_end?: string | null;
          seat_start?: string | null;
          section?: string | null;
          seller_fee?: number;
          seller_id: string;
          seller_notes?: string | null;
          staff_notes?: string | null;
          status?: Database["public"]["Enums"]["listing_status"];
          submitted_at?: string | null;
          ticket_type?: string | null;
          title?: string | null;
          updated_at?: string;
          verification_status?: string;
        };
        Update: {
          accessibility_seating?: boolean;
          buyer_fee?: number;
          cancelled_at?: string | null;
          created_at?: string;
          currency?: string;
          delivery_method?: Database["public"]["Enums"]["delivery_method"];
          event_id?: string;
          expires_at?: string | null;
          general_admission?: boolean;
          id?: string;
          info_requested_at?: string | null;
          instant_delivery?: boolean;
          moderation_reason?: string | null;
          original_provider?: string | null;
          price_per_ticket?: number;
          published_at?: string | null;
          quantity_available?: number;
          quantity_total?: number;
          restrictions?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          row?: string | null;
          seat_end?: string | null;
          seat_start?: string | null;
          section?: string | null;
          seller_fee?: number;
          seller_id?: string;
          seller_notes?: string | null;
          staff_notes?: string | null;
          status?: Database["public"]["Enums"]["listing_status"];
          submitted_at?: string | null;
          ticket_type?: string | null;
          title?: string | null;
          updated_at?: string;
          verification_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listings_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "events";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "listings_seller_id_profiles_fkey";
            columns: ["seller_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          attachment_mime: string | null;
          attachment_original_name: string | null;
          attachment_path: string | null;
          attachment_size: number | null;
          body: string;
          client_id: string | null;
          conversation_id: string;
          created_at: string;
          delivered_at: string;
          id: string;
          message_type: string;
          read_at: string | null;
          sender_id: string | null;
        };
        Insert: {
          attachment_mime?: string | null;
          attachment_original_name?: string | null;
          attachment_path?: string | null;
          attachment_size?: number | null;
          body: string;
          client_id?: string | null;
          conversation_id: string;
          created_at?: string;
          delivered_at?: string;
          id?: string;
          message_type?: string;
          read_at?: string | null;
          sender_id?: string | null;
        };
        Update: {
          attachment_mime?: string | null;
          attachment_original_name?: string | null;
          attachment_path?: string | null;
          attachment_size?: number | null;
          body?: string;
          client_id?: string | null;
          conversation_id?: string;
          created_at?: string;
          delivered_at?: string;
          id?: string;
          message_type?: string;
          read_at?: string | null;
          sender_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          action_url: string | null;
          body: string | null;
          created_at: string;
          id: string;
          read_at: string | null;
          title: string;
          type: string;
          user_id: string;
        };
        Insert: {
          action_url?: string | null;
          body?: string | null;
          created_at?: string;
          id?: string;
          read_at?: string | null;
          title: string;
          type: string;
          user_id: string;
        };
        Update: {
          action_url?: string | null;
          body?: string | null;
          created_at?: string;
          id?: string;
          read_at?: string | null;
          title?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      payment_accounts: {
        Row: {
          account_type: string;
          created_at: string;
          id: string;
          metadata: Json;
          provider: string;
          provider_reference: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          account_type?: string;
          created_at?: string;
          id?: string;
          metadata?: Json;
          provider?: string;
          provider_reference?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_type?: string;
          created_at?: string;
          id?: string;
          metadata?: Json;
          provider?: string;
          provider_reference?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      payment_events: {
        Row: {
          event_type: string;
          id: string;
          intent_id: string | null;
          payload: Json;
          processed_at: string | null;
          processing_error: string | null;
          provider: string;
          provider_event_id: string;
          received_at: string;
          signature: string | null;
          transaction_id: string | null;
        };
        Insert: {
          event_type: string;
          id?: string;
          intent_id?: string | null;
          payload?: Json;
          processed_at?: string | null;
          processing_error?: string | null;
          provider?: string;
          provider_event_id: string;
          received_at?: string;
          signature?: string | null;
          transaction_id?: string | null;
        };
        Update: {
          event_type?: string;
          id?: string;
          intent_id?: string | null;
          payload?: Json;
          processed_at?: string | null;
          processing_error?: string | null;
          provider?: string;
          provider_event_id?: string;
          received_at?: string;
          signature?: string | null;
          transaction_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payment_events_intent_id_fkey";
            columns: ["intent_id"];
            isOneToOne: false;
            referencedRelation: "payment_intents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_events_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_intents: {
        Row: {
          amount: number;
          authorized_at: string | null;
          buyer_id: string;
          cancelled_at: string | null;
          captured_at: string | null;
          created_at: string;
          currency: string;
          expires_at: string | null;
          failed_at: string | null;
          failure_code: string | null;
          failure_reason: string | null;
          id: string;
          idempotency_key: string;
          metadata: Json;
          provider: string;
          provider_reference: string | null;
          status: string;
          transaction_id: string;
          updated_at: string;
        };
        Insert: {
          amount: number;
          authorized_at?: string | null;
          buyer_id: string;
          cancelled_at?: string | null;
          captured_at?: string | null;
          created_at?: string;
          currency?: string;
          expires_at?: string | null;
          failed_at?: string | null;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          idempotency_key: string;
          metadata?: Json;
          provider?: string;
          provider_reference?: string | null;
          status?: string;
          transaction_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          authorized_at?: string | null;
          buyer_id?: string;
          cancelled_at?: string | null;
          captured_at?: string | null;
          created_at?: string;
          currency?: string;
          expires_at?: string | null;
          failed_at?: string | null;
          failure_code?: string | null;
          failure_reason?: string | null;
          id?: string;
          idempotency_key?: string;
          metadata?: Json;
          provider?: string;
          provider_reference?: string | null;
          status?: string;
          transaction_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_intents_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      payouts: {
        Row: {
          amount: number;
          created_at: string;
          currency: string;
          id: string;
          processed_at: string | null;
          provider: string;
          provider_reference: string | null;
          reconciliation_status: string;
          seller_id: string;
          status: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          currency?: string;
          id?: string;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reconciliation_status?: string;
          seller_id: string;
          status?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          currency?: string;
          id?: string;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reconciliation_status?: string;
          seller_id?: string;
          status?: string;
        };
        Relationships: [];
      };
      platform_settings: {
        Row: {
          id: string;
          key: string;
          updated_at: string;
          updated_by: string | null;
          value: Json;
        };
        Insert: {
          id?: string;
          key: string;
          updated_at?: string;
          updated_by?: string | null;
          value: Json;
        };
        Update: {
          id?: string;
          key?: string;
          updated_at?: string;
          updated_by?: string | null;
          value?: Json;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          account_status: Database["public"]["Enums"]["account_status"];
          avatar_url: string | null;
          bio: string | null;
          buyer_rating: number | null;
          cancellation_count: number;
          completed_purchase_count: number;
          completed_sales_count: number;
          created_at: string;
          display_name: string;
          home_city: string | null;
          id: string;
          seller_rating: number | null;
          updated_at: string;
          verification_level: Database["public"]["Enums"]["verification_level"];
        };
        Insert: {
          account_status?: Database["public"]["Enums"]["account_status"];
          avatar_url?: string | null;
          bio?: string | null;
          buyer_rating?: number | null;
          cancellation_count?: number;
          completed_purchase_count?: number;
          completed_sales_count?: number;
          created_at?: string;
          display_name: string;
          home_city?: string | null;
          id: string;
          seller_rating?: number | null;
          updated_at?: string;
          verification_level?: Database["public"]["Enums"]["verification_level"];
        };
        Update: {
          account_status?: Database["public"]["Enums"]["account_status"];
          avatar_url?: string | null;
          bio?: string | null;
          buyer_rating?: number | null;
          cancellation_count?: number;
          completed_purchase_count?: number;
          completed_sales_count?: number;
          created_at?: string;
          display_name?: string;
          home_city?: string | null;
          id?: string;
          seller_rating?: number | null;
          updated_at?: string;
          verification_level?: Database["public"]["Enums"]["verification_level"];
        };
        Relationships: [];
      };
      rate_limit_events: {
        Row: {
          action: string;
          id: number;
          occurred_at: string;
          resource: string | null;
          subject: string;
        };
        Insert: {
          action: string;
          id?: number;
          occurred_at?: string;
          resource?: string | null;
          subject: string;
        };
        Update: {
          action?: string;
          id?: number;
          occurred_at?: string;
          resource?: string | null;
          subject?: string;
        };
        Relationships: [];
      };
      refunds: {
        Row: {
          amount: number;
          created_at: string;
          currency: string;
          failure_reason: string | null;
          id: string;
          intent_id: string | null;
          processed_at: string | null;
          provider: string;
          provider_reference: string | null;
          reason: string | null;
          reconciliation_status: string;
          status: string;
          transaction_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          intent_id?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reason?: string | null;
          reconciliation_status?: string;
          status?: string;
          transaction_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          intent_id?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reason?: string | null;
          reconciliation_status?: string;
          status?: string;
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "refunds_intent_id_fkey";
            columns: ["intent_id"];
            isOneToOne: false;
            referencedRelation: "payment_intents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refunds_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      reports: {
        Row: {
          assigned_to: string | null;
          created_at: string;
          details: string | null;
          id: string;
          reason: string;
          reporter_id: string;
          resolved_at: string | null;
          status: Database["public"]["Enums"]["report_status"];
          target_id: string;
          target_type: string;
        };
        Insert: {
          assigned_to?: string | null;
          created_at?: string;
          details?: string | null;
          id?: string;
          reason: string;
          reporter_id: string;
          resolved_at?: string | null;
          status?: Database["public"]["Enums"]["report_status"];
          target_id: string;
          target_type: string;
        };
        Update: {
          assigned_to?: string | null;
          created_at?: string;
          details?: string | null;
          id?: string;
          reason?: string;
          reporter_id?: string;
          resolved_at?: string | null;
          status?: Database["public"]["Enums"]["report_status"];
          target_id?: string;
          target_type?: string;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          comment: string | null;
          created_at: string;
          id: string;
          rating: number;
          response: string | null;
          response_at: string | null;
          reviewed_user_id: string;
          reviewer_id: string;
          reviewer_role: string;
          transaction_id: string;
        };
        Insert: {
          comment?: string | null;
          created_at?: string;
          id?: string;
          rating: number;
          response?: string | null;
          response_at?: string | null;
          reviewed_user_id: string;
          reviewer_id: string;
          reviewer_role: string;
          transaction_id: string;
        };
        Update: {
          comment?: string | null;
          created_at?: string;
          id?: string;
          rating?: number;
          response?: string | null;
          response_at?: string | null;
          reviewed_user_id?: string;
          reviewer_id?: string;
          reviewer_role?: string;
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      saved_searches: {
        Row: {
          created_at: string;
          filters: Json;
          id: string;
          notification_enabled: boolean;
          query: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          filters?: Json;
          id?: string;
          notification_enabled?: boolean;
          query?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          filters?: Json;
          id?: string;
          notification_enabled?: boolean;
          query?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      seller_transfers: {
        Row: {
          amount: number;
          created_at: string;
          currency: string;
          failure_reason: string | null;
          id: string;
          payout_id: string | null;
          processed_at: string | null;
          provider: string;
          provider_reference: string | null;
          reconciliation_status: string;
          seller_id: string;
          status: string;
          transaction_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          payout_id?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reconciliation_status?: string;
          seller_id: string;
          status?: string;
          transaction_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          currency?: string;
          failure_reason?: string | null;
          id?: string;
          payout_id?: string | null;
          processed_at?: string | null;
          provider?: string;
          provider_reference?: string | null;
          reconciliation_status?: string;
          seller_id?: string;
          status?: string;
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "seller_transfers_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: true;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      ticket_deliveries: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          delivered_at: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at: string | null;
          id: string;
          mime_type: string | null;
          original_filename: string | null;
          seller_id: string;
          seller_note: string | null;
          size_bytes: number | null;
          status: string;
          storage_path: string | null;
          transaction_id: string;
          transfer_reference: string | null;
          updated_at: string;
          viewed_at: string | null;
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at?: string | null;
          id?: string;
          mime_type?: string | null;
          original_filename?: string | null;
          seller_id: string;
          seller_note?: string | null;
          size_bytes?: number | null;
          status?: string;
          storage_path?: string | null;
          transaction_id: string;
          transfer_reference?: string | null;
          updated_at?: string;
          viewed_at?: string | null;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
          delivery_method?: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at?: string | null;
          id?: string;
          mime_type?: string | null;
          original_filename?: string | null;
          seller_id?: string;
          seller_note?: string | null;
          size_bytes?: number | null;
          status?: string;
          storage_path?: string | null;
          transaction_id?: string;
          transfer_reference?: string | null;
          updated_at?: string;
          viewed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ticket_deliveries_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      transaction_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          id: string;
          metadata: Json;
          new_status: Database["public"]["Enums"]["transaction_status"] | null;
          previous_status: Database["public"]["Enums"]["transaction_status"] | null;
          transaction_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: string;
          metadata?: Json;
          new_status?: Database["public"]["Enums"]["transaction_status"] | null;
          previous_status?: Database["public"]["Enums"]["transaction_status"] | null;
          transaction_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: string;
          metadata?: Json;
          new_status?: Database["public"]["Enums"]["transaction_status"] | null;
          previous_status?: Database["public"]["Enums"]["transaction_status"] | null;
          transaction_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transaction_events_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      transactions: {
        Row: {
          blockchain_network: string | null;
          blockchain_tx_hash: string | null;
          buyer_fee: number;
          buyer_id: string;
          buyer_review_deadline: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          escrow_provider: string;
          escrow_reference: string | null;
          id: string;
          idempotency_key: string | null;
          listing_id: string;
          network_fee: number;
          payment_method: string | null;
          provider_transfer_reference: string | null;
          provider_transfer_sent_at: string | null;
          quantity: number;
          reservation_expires_at: string | null;
          seller_delivery_deadline: string | null;
          seller_fee: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address: string | null;
          status: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at: string;
        };
        Insert: {
          blockchain_network?: string | null;
          blockchain_tx_hash?: string | null;
          buyer_fee?: number;
          buyer_id: string;
          buyer_review_deadline?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          escrow_provider?: string;
          escrow_reference?: string | null;
          id?: string;
          idempotency_key?: string | null;
          listing_id: string;
          network_fee?: number;
          payment_method?: string | null;
          provider_transfer_reference?: string | null;
          provider_transfer_sent_at?: string | null;
          quantity: number;
          reservation_expires_at?: string | null;
          seller_delivery_deadline?: string | null;
          seller_fee?: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address?: string | null;
          status?: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at?: string;
        };
        Update: {
          blockchain_network?: string | null;
          blockchain_tx_hash?: string | null;
          buyer_fee?: number;
          buyer_id?: string;
          buyer_review_deadline?: string | null;
          cancelled_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          currency?: string;
          escrow_provider?: string;
          escrow_reference?: string | null;
          id?: string;
          idempotency_key?: string | null;
          listing_id?: string;
          network_fee?: number;
          payment_method?: string | null;
          provider_transfer_reference?: string | null;
          provider_transfer_sent_at?: string | null;
          quantity?: number;
          reservation_expires_at?: string | null;
          seller_delivery_deadline?: string | null;
          seller_fee?: number;
          seller_id?: string;
          seller_proceeds?: number;
          smart_contract_address?: string | null;
          status?: Database["public"]["Enums"]["transaction_status"];
          subtotal?: number;
          total?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "transactions_listing_id_fkey";
            columns: ["listing_id"];
            isOneToOne: false;
            referencedRelation: "listings";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      venues: {
        Row: {
          address: string | null;
          city: string;
          country: string;
          created_at: string;
          id: string;
          latitude: number | null;
          longitude: number | null;
          name: string;
          postal_code: string | null;
          state: string | null;
          timezone: string | null;
        };
        Insert: {
          address?: string | null;
          city: string;
          country?: string;
          created_at?: string;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name: string;
          postal_code?: string | null;
          state?: string | null;
          timezone?: string | null;
        };
        Update: {
          address?: string | null;
          city?: string;
          country?: string;
          created_at?: string;
          id?: string;
          latitude?: number | null;
          longitude?: number | null;
          name?: string;
          postal_code?: string | null;
          state?: string | null;
          timezone?: string | null;
        };
        Relationships: [];
      };
      wallet_connections: {
        Row: {
          chain_id: number;
          created_at: string;
          id: string;
          is_primary: boolean;
          user_id: string;
          verified_at: string | null;
          wallet_address: string;
          wallet_provider: string | null;
        };
        Insert: {
          chain_id: number;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          user_id: string;
          verified_at?: string | null;
          wallet_address: string;
          wallet_provider?: string | null;
        };
        Update: {
          chain_id?: number;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          user_id?: string;
          verified_at?: string | null;
          wallet_address?: string;
          wallet_provider?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      _process_payment_event: {
        Args: {
          _event_type: string;
          _intent: Database["public"]["Tables"]["payment_intents"]["Row"];
        };
        Returns: undefined;
      };
      accept_ticket_delivery: {
        Args: { _tx_id: string };
        Returns: {
          blockchain_network: string | null;
          blockchain_tx_hash: string | null;
          buyer_fee: number;
          buyer_id: string;
          buyer_review_deadline: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          escrow_provider: string;
          escrow_reference: string | null;
          id: string;
          idempotency_key: string | null;
          listing_id: string;
          network_fee: number;
          payment_method: string | null;
          provider_transfer_reference: string | null;
          provider_transfer_sent_at: string | null;
          quantity: number;
          reservation_expires_at: string | null;
          seller_delivery_deadline: string | null;
          seller_fee: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address: string | null;
          status: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "transactions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      auto_complete_transactions: { Args: { _limit?: number }; Returns: number };
      calc_transaction_amounts: {
        Args: { _price: number; _quantity: number };
        Returns: {
          buyer_fee: number;
          network_fee: number;
          seller_fee: number;
          seller_proceeds: number;
          subtotal: number;
          total: number;
        }[];
      };
      cancel_listing: {
        Args: { _listing_id: string };
        Returns: {
          accessibility_seating: boolean;
          buyer_fee: number;
          cancelled_at: string | null;
          created_at: string;
          currency: string;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          event_id: string;
          expires_at: string | null;
          general_admission: boolean;
          id: string;
          info_requested_at: string | null;
          instant_delivery: boolean;
          moderation_reason: string | null;
          original_provider: string | null;
          price_per_ticket: number;
          published_at: string | null;
          quantity_available: number;
          quantity_total: number;
          restrictions: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          row: string | null;
          seat_end: string | null;
          seat_start: string | null;
          section: string | null;
          seller_fee: number;
          seller_id: string;
          seller_notes: string | null;
          staff_notes: string | null;
          status: Database["public"]["Enums"]["listing_status"];
          submitted_at: string | null;
          ticket_type: string | null;
          title: string | null;
          updated_at: string;
          verification_status: string;
        };
        SetofOptions: {
          from: "*";
          to: "listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_reserved_transaction: {
        Args: { _transaction_id: string };
        Returns: {
          blockchain_network: string | null;
          blockchain_tx_hash: string | null;
          buyer_fee: number;
          buyer_id: string;
          buyer_review_deadline: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          escrow_provider: string;
          escrow_reference: string | null;
          id: string;
          idempotency_key: string | null;
          listing_id: string;
          network_fee: number;
          payment_method: string | null;
          provider_transfer_reference: string | null;
          provider_transfer_sent_at: string | null;
          quantity: number;
          reservation_expires_at: string | null;
          seller_delivery_deadline: string | null;
          seller_fee: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address: string | null;
          status: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "transactions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      check_rate_limit: {
        Args: {
          _action: string;
          _limit: number;
          _resource: string;
          _subject: string;
          _window: string;
        };
        Returns: undefined;
      };
      create_payment_intent: {
        Args: { _idempotency_key: string; _tx_id: string };
        Returns: {
          amount: number;
          authorized_at: string | null;
          buyer_id: string;
          cancelled_at: string | null;
          captured_at: string | null;
          created_at: string;
          currency: string;
          expires_at: string | null;
          failed_at: string | null;
          failure_code: string | null;
          failure_reason: string | null;
          id: string;
          idempotency_key: string;
          metadata: Json;
          provider: string;
          provider_reference: string | null;
          status: string;
          transaction_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "payment_intents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      delete_draft_listing: {
        Args: { _listing_id: string };
        Returns: undefined;
      };
      ensure_demo_payment_account: {
        Args: { _user_id: string };
        Returns: {
          account_type: string;
          created_at: string;
          id: string;
          metadata: Json;
          provider: string;
          provider_reference: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "payment_accounts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      ensure_transaction_conversation: {
        Args: { _tx_id: string };
        Returns: string;
      };
      events_search_vector: {
        Args: {
          _category: string;
          _city: string;
          _performer: string;
          _title: string;
          _venue_name: string;
        };
        Returns: unknown;
      };
      expire_reserved_transactions: {
        Args: { _limit?: number };
        Returns: number;
      };
      finalize_ticket_delivery: {
        Args: {
          _delivery_id: string;
          _mime_type: string;
          _original_filename: string;
          _seller_note?: string;
          _size_bytes: number;
          _storage_path: string;
        };
        Returns: {
          accepted_at: string | null;
          created_at: string;
          delivered_at: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at: string | null;
          id: string;
          mime_type: string | null;
          original_filename: string | null;
          seller_id: string;
          seller_note: string | null;
          size_bytes: number | null;
          status: string;
          storage_path: string | null;
          transaction_id: string;
          transfer_reference: string | null;
          updated_at: string;
          viewed_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "ticket_deliveries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      is_staff: { Args: { _user_id: string }; Returns: boolean };
      is_tx_participant: {
        Args: { _tx: string; _uid: string };
        Returns: boolean;
      };
      mark_all_notifications_read: { Args: never; Returns: number };
      mark_conversation_read: {
        Args: { _conversation_id: string };
        Returns: undefined;
      };
      mark_notification_read: {
        Args: { _id: string };
        Returns: {
          action_url: string | null;
          body: string | null;
          created_at: string;
          id: string;
          read_at: string | null;
          title: string;
          type: string;
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "notifications";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      mark_provider_transfer_sent: {
        Args: { _reference: string; _seller_note?: string; _tx_id: string };
        Returns: {
          blockchain_network: string | null;
          blockchain_tx_hash: string | null;
          buyer_fee: number;
          buyer_id: string;
          buyer_review_deadline: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          escrow_provider: string;
          escrow_reference: string | null;
          id: string;
          idempotency_key: string | null;
          listing_id: string;
          network_fee: number;
          payment_method: string | null;
          provider_transfer_reference: string | null;
          provider_transfer_sent_at: string | null;
          quantity: number;
          reservation_expires_at: string | null;
          seller_delivery_deadline: string | null;
          seller_fee: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address: string | null;
          status: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "transactions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      mark_transaction_protected_for_testing: {
        Args: { _tx_id: string };
        Returns: {
          blockchain_network: string | null;
          blockchain_tx_hash: string | null;
          buyer_fee: number;
          buyer_id: string;
          buyer_review_deadline: string | null;
          cancelled_at: string | null;
          completed_at: string | null;
          created_at: string;
          currency: string;
          escrow_provider: string;
          escrow_reference: string | null;
          id: string;
          idempotency_key: string | null;
          listing_id: string;
          network_fee: number;
          payment_method: string | null;
          provider_transfer_reference: string | null;
          provider_transfer_sent_at: string | null;
          quantity: number;
          reservation_expires_at: string | null;
          seller_delivery_deadline: string | null;
          seller_fee: number;
          seller_id: string;
          seller_proceeds: number;
          smart_contract_address: string | null;
          status: Database["public"]["Enums"]["transaction_status"];
          subtotal: number;
          total: number;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "transactions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      moderate_event_request: {
        Args: {
          _action: string;
          _link_event_id?: string;
          _new_event?: Json;
          _reason?: string;
          _request_id: string;
          _staff_notes?: string;
        };
        Returns: {
          city: string | null;
          created_at: string;
          created_event_id: string | null;
          duplicate_of_event_id: string | null;
          external_url: string | null;
          id: string;
          moderation_reason: string | null;
          notes: string | null;
          performer: string | null;
          requester_id: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          staff_notes: string | null;
          starts_at: string | null;
          state: string | null;
          status: string;
          title: string;
          updated_at: string;
          venue_name: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "event_requests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      moderate_listing: {
        Args: {
          _action: string;
          _listing_id: string;
          _reason?: string;
          _staff_notes?: string;
        };
        Returns: {
          accessibility_seating: boolean;
          buyer_fee: number;
          cancelled_at: string | null;
          created_at: string;
          currency: string;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          event_id: string;
          expires_at: string | null;
          general_admission: boolean;
          id: string;
          info_requested_at: string | null;
          instant_delivery: boolean;
          moderation_reason: string | null;
          original_provider: string | null;
          price_per_ticket: number;
          published_at: string | null;
          quantity_available: number;
          quantity_total: number;
          restrictions: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          row: string | null;
          seat_end: string | null;
          seat_start: string | null;
          section: string | null;
          seller_fee: number;
          seller_id: string;
          seller_notes: string | null;
          staff_notes: string | null;
          status: Database["public"]["Enums"]["listing_status"];
          submitted_at: string | null;
          ticket_type: string | null;
          title: string | null;
          updated_at: string;
          verification_status: string;
        };
        SetofOptions: {
          from: "*";
          to: "listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      open_dispute: {
        Args: {
          _category: string;
          _description: string;
          _desired_outcome: string;
          _evidence?: Json;
          _reason: string;
          _requested_amount?: number;
          _transaction_id: string;
        };
        Returns: string;
      };
      profile_is_visible: { Args: { _profile_id: string }; Returns: boolean };
      record_delivery_access: {
        Args: { _delivery_id: string };
        Returns: {
          accepted_at: string | null;
          created_at: string;
          delivered_at: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at: string | null;
          id: string;
          mime_type: string | null;
          original_filename: string | null;
          seller_id: string;
          seller_note: string | null;
          size_bytes: number | null;
          status: string;
          storage_path: string | null;
          transaction_id: string;
          transfer_reference: string | null;
          updated_at: string;
          viewed_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "ticket_deliveries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_external_transfer_delivery: {
        Args: {
          _seller_note?: string;
          _transfer_reference: string;
          _tx_id: string;
        };
        Returns: {
          accepted_at: string | null;
          created_at: string;
          delivered_at: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at: string | null;
          id: string;
          mime_type: string | null;
          original_filename: string | null;
          seller_id: string;
          seller_note: string | null;
          size_bytes: number | null;
          status: string;
          storage_path: string | null;
          transaction_id: string;
          transfer_reference: string | null;
          updated_at: string;
          viewed_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "ticket_deliveries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      reply_to_review: {
        Args: { _response: string; _review_id: string };
        Returns: undefined;
      };
      reservation_duration_seconds: { Args: never; Returns: number };
      reserve_listing: {
        Args: {
          _idempotency_key: string;
          _listing_id: string;
          _quantity: number;
        };
        Returns: {
          reservation_expires_at: string;
          transaction_id: string;
        }[];
      };
      resolve_dispute: {
        Args: {
          _dispute_id: string;
          _refund_amount?: number;
          _resolution_note: string;
          _resolution_type: string;
        };
        Returns: undefined;
      };
      send_transaction_message: {
        Args: {
          _attachment_mime?: string;
          _attachment_name?: string;
          _attachment_path?: string;
          _attachment_size?: number;
          _body: string;
          _client_id?: string;
          _tx_id: string;
        };
        Returns: {
          attachment_mime: string | null;
          attachment_original_name: string | null;
          attachment_path: string | null;
          attachment_size: number | null;
          body: string;
          client_id: string | null;
          conversation_id: string;
          created_at: string;
          delivered_at: string;
          id: string;
          message_type: string;
          read_at: string | null;
          sender_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "messages";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      set_evidence_review: {
        Args: {
          _evidence_id: string;
          _notes?: string;
          _status: Database["public"]["Enums"]["evidence_review_status"];
        };
        Returns: {
          created_at: string;
          file_type: string | null;
          id: string;
          listing_id: string;
          review_notes: string | null;
          review_status: Database["public"]["Enums"]["evidence_review_status"];
          reviewed_at: string | null;
          reviewer_id: string | null;
          storage_path: string;
          uploader_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "listing_evidence";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      simulate_payment_authorization: {
        Args: { _failure_reason?: string; _intent_id: string; _outcome: string };
        Returns: {
          amount: number;
          authorized_at: string | null;
          buyer_id: string;
          cancelled_at: string | null;
          captured_at: string | null;
          created_at: string;
          currency: string;
          expires_at: string | null;
          failed_at: string | null;
          failure_code: string | null;
          failure_reason: string | null;
          id: string;
          idempotency_key: string;
          metadata: Json;
          provider: string;
          provider_reference: string | null;
          status: string;
          transaction_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "payment_intents";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      simulate_refund: {
        Args: { _reason: string; _tx_id: string };
        Returns: {
          amount: number;
          created_at: string;
          currency: string;
          failure_reason: string | null;
          id: string;
          intent_id: string | null;
          processed_at: string | null;
          provider: string;
          provider_reference: string | null;
          reason: string | null;
          reconciliation_status: string;
          status: string;
          transaction_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "refunds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      simulate_seller_transfer: {
        Args: { _tx_id: string };
        Returns: {
          amount: number;
          created_at: string;
          currency: string;
          failure_reason: string | null;
          id: string;
          payout_id: string | null;
          processed_at: string | null;
          provider: string;
          provider_reference: string | null;
          reconciliation_status: string;
          seller_id: string;
          status: string;
          transaction_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "seller_transfers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      start_ticket_delivery: {
        Args: { _tx_id: string };
        Returns: {
          accepted_at: string | null;
          created_at: string;
          delivered_at: string | null;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          first_accessed_at: string | null;
          id: string;
          mime_type: string | null;
          original_filename: string | null;
          seller_id: string;
          seller_note: string | null;
          size_bytes: number | null;
          status: string;
          storage_path: string | null;
          transaction_id: string;
          transfer_reference: string | null;
          updated_at: string;
          viewed_at: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "ticket_deliveries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      submit_listing: {
        Args: { _listing_id: string };
        Returns: {
          accessibility_seating: boolean;
          buyer_fee: number;
          cancelled_at: string | null;
          created_at: string;
          currency: string;
          delivery_method: Database["public"]["Enums"]["delivery_method"];
          event_id: string;
          expires_at: string | null;
          general_admission: boolean;
          id: string;
          info_requested_at: string | null;
          instant_delivery: boolean;
          moderation_reason: string | null;
          original_provider: string | null;
          price_per_ticket: number;
          published_at: string | null;
          quantity_available: number;
          quantity_total: number;
          restrictions: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          row: string | null;
          seat_end: string | null;
          seat_start: string | null;
          section: string | null;
          seller_fee: number;
          seller_id: string;
          seller_notes: string | null;
          staff_notes: string | null;
          status: Database["public"]["Enums"]["listing_status"];
          submitted_at: string | null;
          ticket_type: string | null;
          title: string | null;
          updated_at: string;
          verification_status: string;
        };
        SetofOptions: {
          from: "*";
          to: "listings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      submit_review: {
        Args: { _comment: string; _rating: number; _transaction_id: string };
        Returns: string;
      };
      upsert_seatgeek_event: { Args: { _payload: Json }; Returns: Json };
      upsert_ticketmaster_event: { Args: { _payload: Json }; Returns: Json };
    };
    Enums: {
      account_status: "active" | "suspended" | "closed";
      app_role: "user" | "moderator" | "support" | "admin";
      delivery_method: "digital_transfer" | "mobile_transfer" | "pdf_release" | "physical_exchange";
      dispute_status: "open" | "under_review" | "resolved_buyer" | "resolved_seller" | "cancelled";
      event_status: "scheduled" | "postponed" | "cancelled" | "completed";
      evidence_review_status: "pending" | "approved" | "rejected" | "insufficient" | "suspicious";
      listing_status:
        | "draft"
        | "pending_review"
        | "active"
        | "reserved"
        | "sold"
        | "expired"
        | "cancelled"
        | "rejected"
        | "suspended"
        | "needs_info";
      report_status: "open" | "under_review" | "actioned" | "dismissed";
      transaction_status:
        | "draft"
        | "awaiting_payment"
        | "payment_processing"
        | "funds_protected"
        | "awaiting_delivery"
        | "delivered"
        | "buyer_review_period"
        | "completed"
        | "cancelled"
        | "refunded"
        | "disputed"
        | "reserved"
        | "reservation_expired"
        | "payment_authorizing"
        | "payment_failed";
      verification_level: "unverified" | "email" | "phone" | "id_verified";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      account_status: ["active", "suspended", "closed"],
      app_role: ["user", "moderator", "support", "admin"],
      delivery_method: ["digital_transfer", "mobile_transfer", "pdf_release", "physical_exchange"],
      dispute_status: ["open", "under_review", "resolved_buyer", "resolved_seller", "cancelled"],
      event_status: ["scheduled", "postponed", "cancelled", "completed"],
      evidence_review_status: ["pending", "approved", "rejected", "insufficient", "suspicious"],
      listing_status: [
        "draft",
        "pending_review",
        "active",
        "reserved",
        "sold",
        "expired",
        "cancelled",
        "rejected",
        "suspended",
        "needs_info",
      ],
      report_status: ["open", "under_review", "actioned", "dismissed"],
      transaction_status: [
        "draft",
        "awaiting_payment",
        "payment_processing",
        "funds_protected",
        "awaiting_delivery",
        "delivered",
        "buyer_review_period",
        "completed",
        "cancelled",
        "refunded",
        "disputed",
        "reserved",
        "reservation_expired",
        "payment_authorizing",
        "payment_failed",
      ],
      verification_level: ["unverified", "email", "phone", "id_verified"],
    },
  },
} as const;
