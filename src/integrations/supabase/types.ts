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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      account_deletion_cleanup: {
        Row: {
          attempts: number
          created_at: string
          deleted_user_id: string
          detail: string | null
          id: string
          resolved_at: string | null
          step: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          deleted_user_id: string
          detail?: string | null
          id?: string
          resolved_at?: string | null
          step: string
        }
        Update: {
          attempts?: number
          created_at?: string
          deleted_user_id?: string
          detail?: string | null
          id?: string
          resolved_at?: string | null
          step?: string
        }
        Relationships: []
      }
      ai_scan_usage: {
        Row: {
          day: string
          scans: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          scans?: number
          user_id: string
        }
        Update: {
          day?: string
          scans?: number
          user_id?: string
        }
        Relationships: []
      }
      apple_account_events: {
        Row: {
          action: string
          apple_subject_sha256: string
          event_time: string | null
          event_type: string
          jti: string
          received_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string
          apple_subject_sha256: string
          event_time?: string | null
          event_type: string
          jti: string
          received_at?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          apple_subject_sha256?: string
          event_time?: string | null
          event_type?: string
          jti?: string
          received_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      apple_maps_daily_calls: {
        Row: {
          calls: number
          day: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          day: string
        }
        Update: {
          calls?: number
          day?: string
        }
        Relationships: []
      }
      apple_maps_usage: {
        Row: {
          count: number
          day: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          day: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          user_id?: string
        }
        Relationships: []
      }
      apple_place_cache: {
        Row: {
          apple_place_id: string
          categories: string[] | null
          fetched_at: string
          formatted_address: string | null
          latitude: number | null
          longitude: number | null
          name: string | null
          phone: string | null
          raw: Json | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          apple_place_id: string
          categories?: string[] | null
          fetched_at?: string
          formatted_address?: string | null
          latitude?: number | null
          longitude?: number | null
          name?: string | null
          phone?: string | null
          raw?: Json | null
          website?: string | null
        }
        Update: {
          apple_place_id?: string
          categories?: string[] | null
          fetched_at?: string
          formatted_address?: string | null
          latitude?: number | null
          longitude?: number | null
          name?: string | null
          phone?: string | null
          raw?: Json | null
          website?: string | null
        }
        Relationships: []
      }
      blocked_users: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      cellar_items: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_preset: boolean
          name: string
          rating: number | null
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_preset?: boolean
          name: string
          rating?: number | null
          type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_preset?: boolean
          name?: string
          rating?: number | null
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      content_reports: {
        Row: {
          alerted_at: string | null
          content_id: string | null
          content_type: string | null
          created_at: string
          description: string | null
          id: string
          moderator_notes: string | null
          reason: string
          reported_user_id: string
          reporter_id: string
          reviewed_at: string | null
          status: string
          via_anonymous: boolean
        }
        ComputedFields: never
        Insert: {
          alerted_at?: string | null
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          description?: string | null
          id?: string
          moderator_notes?: string | null
          reason: string
          reported_user_id: string
          reporter_id: string
          reviewed_at?: string | null
          status?: string
          via_anonymous?: boolean
        }
        Update: {
          alerted_at?: string | null
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          description?: string | null
          id?: string
          moderator_notes?: string | null
          reason?: string
          reported_user_id?: string
          reporter_id?: string
          reviewed_at?: string | null
          status?: string
          via_anonymous?: boolean
        }
        Relationships: []
      }
      custom_list_item_images: {
        Row: {
          created_at: string
          id: string
          image_url: string
          item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          item_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_item_images_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "custom_list_items"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_list_item_owner_values: {
        Row: {
          item_id: string
          list_id: string
          updated_at: string
          user_id: string
          values: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          item_id: string
          list_id: string
          updated_at?: string
          user_id: string
          values?: NonNullable<Json>
        }
        Update: {
          item_id?: string
          list_id?: string
          updated_at?: string
          user_id?: string
          values?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_item_owner_values_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "custom_list_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_list_item_owner_values_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_list_items: {
        Row: {
          address: string | null
          apple_place_id: string | null
          completed_at: string | null
          created_at: string
          id: string
          latitude: number | null
          list_id: string
          longitude: number | null
          name: string
          notes: string | null
          price_level: number | null
          price_manual: number | null
          rating: number | null
          rating_manual: number | null
          status: string
          status_id: string | null
          type_id: string | null
          type_ids: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          apple_place_id?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          latitude?: number | null
          list_id: string
          longitude?: number | null
          name: string
          notes?: string | null
          price_level?: number | null
          price_manual?: number | null
          rating?: number | null
          rating_manual?: number | null
          status?: string
          status_id?: string | null
          type_id?: string | null
          type_ids?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          apple_place_id?: string | null
          completed_at?: string | null
          created_at?: string
          id?: string
          latitude?: number | null
          list_id?: string
          longitude?: number | null
          name?: string
          notes?: string | null
          price_level?: number | null
          price_manual?: number | null
          rating?: number | null
          rating_manual?: number | null
          status?: string
          status_id?: string | null
          type_id?: string | null
          type_ids?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_items_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_list_items_status_id_fkey"
            columns: ["status_id"]
            isOneToOne: false
            referencedRelation: "custom_list_statuses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_list_items_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "custom_list_types"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_list_owner_settings: {
        Row: {
          fields: NonNullable<Json>
          list_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          fields?: NonNullable<Json>
          list_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          fields?: NonNullable<Json>
          list_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_owner_settings_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: true
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_list_statuses: {
        Row: {
          created_at: string
          id: string
          list_id: string
          name: string
          sort_order: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          list_id: string
          name: string
          sort_order?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          list_id?: string
          name?: string
          sort_order?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_statuses_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_list_types: {
        Row: {
          color: string
          created_at: string
          icon: string | null
          id: string
          list_id: string
          name: string
          sort_order: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          icon?: string | null
          id?: string
          list_id: string
          name: string
          sort_order?: number | null
          user_id: string
        }
        Update: {
          color?: string
          created_at?: string
          icon?: string | null
          id?: string
          list_id?: string
          name?: string
          sort_order?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_list_types_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_lists: {
        Row: {
          color: string
          created_at: string
          discovery_token: string
          icon: string
          id: string
          name: string
          price_mode: string
          rating_mode: string
          show_location: boolean
          show_notes: boolean
          show_photos: boolean
          show_price: boolean
          show_rating: boolean
          sort_order: number | null
          status_done_label: string
          status_todo_label: string
          updated_at: string
          user_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          discovery_token?: string
          icon?: string
          id?: string
          name: string
          price_mode?: string
          rating_mode?: string
          show_location?: boolean
          show_notes?: boolean
          show_photos?: boolean
          show_price?: boolean
          show_rating?: boolean
          sort_order?: number | null
          status_done_label?: string
          status_todo_label?: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          color?: string
          created_at?: string
          discovery_token?: string
          icon?: string
          id?: string
          name?: string
          price_mode?: string
          rating_mode?: string
          show_location?: boolean
          show_notes?: boolean
          show_photos?: boolean
          show_price?: boolean
          show_rating?: boolean
          sort_order?: number | null
          status_done_label?: string
          status_todo_label?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      daily_push_sent: {
        Row: {
          claimed_at: string
          last_sent_date: string
          push_kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          last_sent_date: string
          push_kind: string
          user_id: string
        }
        Update: {
          claimed_at?: string
          last_sent_date?: string
          push_kind?: string
          user_id?: string
        }
        Relationships: []
      }
      device_tokens: {
        Row: {
          created_at: string
          id: string
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          platform?: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_otp: {
        Row: {
          code: string
          created_at: string
          email: string
          expires_at: string
          id: string
          locked_until: string | null
          verification_attempts: number | null
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          locked_until?: string | null
          verification_attempts?: number | null
          verified?: boolean
        }
        Update: {
          code?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          locked_until?: string | null
          verification_attempts?: number | null
          verified?: boolean
        }
        Relationships: []
      }
      engagement_reminders: {
        Row: {
          last_sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_sent_at?: string
          user_id: string
        }
        Update: {
          last_sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      feedback_submissions: {
        Row: {
          app_version: string | null
          category: string
          client_request_id: string
          created_at: string
          id: string
          message: string
          platform: string | null
          submitter_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          category: string
          client_request_id: string
          created_at?: string
          id?: string
          message: string
          platform?: string | null
          submitter_id?: string
        }
        Update: {
          app_version?: string | null
          category?: string
          client_request_id?: string
          created_at?: string
          id?: string
          message?: string
          platform?: string | null
          submitter_id?: string
        }
        Relationships: []
      }
      folders: {
        Row: {
          color: string | null
          created_at: string
          icon: string | null
          id: string
          name: string
          sort_order: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          name: string
          sort_order?: number | null
          user_id: string
        }
        Update: {
          color?: string | null
          created_at?: string
          icon?: string | null
          id?: string
          name?: string
          sort_order?: number | null
          user_id?: string
        }
        Relationships: []
      }
      follows: {
        Row: {
          created_at: string
          follower_id: string
          following_id: string
          id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_id: string
          following_id: string
          id?: string
          status?: string
        }
        Update: {
          created_at?: string
          follower_id?: string
          following_id?: string
          id?: string
          status?: string
        }
        Relationships: []
      }
      good_morning_sent: {
        Row: {
          last_sent_date: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_sent_date: string
          user_id: string
        }
        Update: {
          last_sent_date?: string
          user_id?: string
        }
        Relationships: []
      }
      moderation_actions: {
        Row: {
          action: string
          content_id: string | null
          content_type: string | null
          created_at: string
          id: string
          moderator_id: string | null
          note: string | null
          report_id: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          id?: string
          moderator_id?: string | null
          note?: string | null
          report_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          content_id?: string | null
          content_type?: string | null
          created_at?: string
          id?: string
          moderator_id?: string | null
          note?: string | null
          report_id?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "moderation_actions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "content_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_actions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "moderation_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_hidden: {
        Row: {
          content_id: string
          content_type: string
          created_at: string
          hidden_by: string | null
          owner_id: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          content_id: string
          content_type: string
          created_at?: string
          hidden_by?: string | null
          owner_id?: string | null
          reason: string
        }
        Update: {
          content_id?: string
          content_type?: string
          created_at?: string
          hidden_by?: string | null
          owner_id?: string | null
          reason?: string
        }
        Relationships: []
      }
      news_items: {
        Row: {
          city: string
          created_at: string
          id: string
          image_url: string | null
          published_at: string
          source_name: string | null
          source_url: string | null
          summary: string | null
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          city: string
          created_at?: string
          id?: string
          image_url?: string | null
          published_at?: string
          source_name?: string | null
          source_url?: string | null
          summary?: string | null
          title: string
          type?: string
        }
        Update: {
          city?: string
          created_at?: string
          id?: string
          image_url?: string | null
          published_at?: string
          source_name?: string | null
          source_url?: string | null
          summary?: string | null
          title?: string
          type?: string
        }
        Relationships: []
      }
      news_sources: {
        Row: {
          active: boolean
          city: string
          created_at: string
          id: string
          label: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          city: string
          created_at?: string
          id?: string
          label?: string | null
          url: string
        }
        Update: {
          active?: boolean
          city?: string
          created_at?: string
          id?: string
          label?: string | null
          url?: string
        }
        Relationships: []
      }
      notification_consents: {
        Row: {
          consent_version: string
          consented_at: string
          push_kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consent_version: string
          consented_at?: string
          push_kind: string
          user_id: string
        }
        Update: {
          consent_version?: string
          consented_at?: string
          push_kind?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          push_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          push_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          push_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      official_collections: {
        Row: {
          city: string | null
          cover: string
          created_at: string
          created_by: string | null
          description: string
          guest_approved_at: string | null
          guest_approved_by: string | null
          guest_visible: boolean
          list_id: string
          preset_key: string
          published_at: string | null
          sort_order: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          cover?: string
          created_at?: string
          created_by?: string | null
          description: string
          guest_approved_at?: string | null
          guest_approved_by?: string | null
          guest_visible?: boolean
          list_id: string
          preset_key: string
          published_at?: string | null
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          city?: string | null
          cover?: string
          created_at?: string
          created_by?: string | null
          description?: string
          guest_approved_at?: string | null
          guest_approved_by?: string | null
          guest_visible?: boolean
          list_id?: string
          preset_key?: string
          published_at?: string | null
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "official_collections_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: true
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      otp_rate_limits: {
        Row: {
          created_at: string | null
          email: string
          id: string
          request_count: number | null
          window_start: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email: string
          id?: string
          request_count?: number | null
          window_start?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          id?: string
          request_count?: number | null
          window_start?: string | null
        }
        Relationships: []
      }
      passport_stamps: {
        Row: {
          created_at: string
          id: string
          kind: string
          referral_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          referral_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          referral_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "passport_stamps_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      place_cache: {
        Row: {
          address: string | null
          apple_place_id: string
          category: string | null
          country_code: string | null
          expires_at: string
          fetched_at: string
          latitude: number | null
          longitude: number | null
          name: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          apple_place_id: string
          category?: string | null
          country_code?: string | null
          expires_at: string
          fetched_at?: string
          latitude?: number | null
          longitude?: number | null
          name?: string | null
        }
        Update: {
          address?: string | null
          apple_place_id?: string
          category?: string | null
          country_code?: string | null
          expires_at?: string
          fetched_at?: string
          latitude?: number | null
          longitude?: number | null
          name?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_color: string
          avatar_emoji: string
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string | null
          id: string
          is_private: boolean
          referral_code: string | null
          timezone: string | null
          updated_at: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_color?: string
          avatar_emoji?: string
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          is_private?: boolean
          referral_code?: string | null
          timezone?: string | null
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          avatar_color?: string
          avatar_emoji?: string
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          is_private?: boolean
          referral_code?: string | null
          timezone?: string | null
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: []
      }
      recipes: {
        Row: {
          cook_temp: number | null
          cook_temp_unit: string | null
          cook_time_minutes: number | null
          created_at: string
          description: string | null
          difficulty: string | null
          id: string
          image_url: string | null
          ingredients: Json | null
          instructions: Json | null
          is_public: boolean
          prep_time_minutes: number | null
          servings: number | null
          tags: string[] | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cook_temp?: number | null
          cook_temp_unit?: string | null
          cook_time_minutes?: number | null
          created_at?: string
          description?: string | null
          difficulty?: string | null
          id?: string
          image_url?: string | null
          ingredients?: Json | null
          instructions?: Json | null
          is_public?: boolean
          prep_time_minutes?: number | null
          servings?: number | null
          tags?: string[] | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cook_temp?: number | null
          cook_temp_unit?: string | null
          cook_time_minutes?: number | null
          created_at?: string
          description?: string | null
          difficulty?: string | null
          id?: string
          image_url?: string | null
          ingredients?: Json | null
          instructions?: Json | null
          is_public?: boolean
          prep_time_minutes?: number | null
          servings?: number | null
          tags?: string[] | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      referrals: {
        Row: {
          created_at: string
          id: string
          qualified_at: string | null
          referral_code: string
          referred_user_id: string | null
          referrer_user_id: string
          rejected_reason: string | null
          rewarded_at: string | null
          shared_content_id: string | null
          shared_content_type: string | null
          signup_at: string | null
          source: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referral_code: string
          referred_user_id?: string | null
          referrer_user_id: string
          rejected_reason?: string | null
          rewarded_at?: string | null
          shared_content_id?: string | null
          shared_content_type?: string | null
          signup_at?: string | null
          source?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referral_code?: string
          referred_user_id?: string | null
          referrer_user_id?: string
          rejected_reason?: string | null
          rewarded_at?: string | null
          shared_content_id?: string | null
          shared_content_type?: string | null
          signup_at?: string | null
          source?: string | null
          status?: string
        }
        Relationships: []
      }
      restaurant_images: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          image_url: string
          restaurant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          image_url: string
          restaurant_id: string
          user_id: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          image_url?: string
          restaurant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_images_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: false
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_owner_values: {
        Row: {
          restaurant_id: string
          updated_at: string
          user_id: string
          values: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          restaurant_id: string
          updated_at?: string
          user_id: string
          values?: NonNullable<Json>
        }
        Update: {
          restaurant_id?: string
          updated_at?: string
          user_id?: string
          values?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_owner_values_restaurant_id_fkey"
            columns: ["restaurant_id"]
            isOneToOne: true
            referencedRelation: "restaurants"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurants: {
        Row: {
          address: string | null
          apple_place_id: string | null
          category: string | null
          created_at: string
          folder_id: string | null
          folder_ids: string[]
          id: string
          latitude: number | null
          longitude: number | null
          name: string
          notes: string | null
          place_id: string | null
          price_level: number | null
          rating: number | null
          status: string
          updated_at: string
          user_id: string
          visited_at: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          apple_place_id?: string | null
          category?: string | null
          created_at?: string
          folder_id?: string | null
          folder_ids?: string[]
          id?: string
          latitude?: number | null
          longitude?: number | null
          name: string
          notes?: string | null
          place_id?: string | null
          price_level?: number | null
          rating?: number | null
          status?: string
          updated_at?: string
          user_id: string
          visited_at?: string | null
        }
        Update: {
          address?: string | null
          apple_place_id?: string | null
          category?: string | null
          created_at?: string
          folder_id?: string | null
          folder_ids?: string[]
          id?: string
          latitude?: number | null
          longitude?: number | null
          name?: string
          notes?: string | null
          place_id?: string | null
          price_level?: number | null
          rating?: number | null
          status?: string
          updated_at?: string
          user_id?: string
          visited_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "restaurants_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "folders"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_account_deletions: {
        Row: {
          list_ids: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          list_ids: string[]
          user_id: string
        }
        Update: {
          list_ids?: string[]
          user_id?: string
        }
        Relationships: []
      }
      shared_list_conversions: {
        Row: {
          item_map: NonNullable<Json>
          recipient_id: string
          shared_id: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          item_map: NonNullable<Json>
          recipient_id: string
          shared_id: string
          source_id: string
        }
        Update: {
          item_map?: NonNullable<Json>
          recipient_id?: string
          shared_id?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_conversions_shared_id_fkey"
            columns: ["shared_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_list_conversions_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "custom_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_list_item_comments: {
        Row: {
          comment: string
          created_at: string
          id: string
          item_id: string
          list_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          comment: string
          created_at?: string
          id?: string
          item_id: string
          list_id: string
          user_id: string
        }
        Update: {
          comment?: string
          created_at?: string
          id?: string
          item_id?: string
          list_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_item_comments_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shared_list_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_list_item_comments_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_list_item_images: {
        Row: {
          created_at: string
          id: string
          image_url: string
          item_id: string
          list_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          item_id: string
          list_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          item_id?: string
          list_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_item_images_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shared_list_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_list_item_images_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_list_items: {
        Row: {
          added_by: string
          address: string | null
          apple_place_id: string | null
          created_at: string
          edit_revision: number
          id: string
          latitude: number | null
          list_id: string
          longitude: number | null
          name: string
          notes: string | null
          price_level: number | null
          rating: number | null
          status: string
          status_id: string | null
          type_ids: string[]
          updated_at: string
          visited_at: string | null
        }
        ComputedFields: never
        Insert: {
          added_by: string
          address?: string | null
          apple_place_id?: string | null
          created_at?: string
          edit_revision?: number
          id?: string
          latitude?: number | null
          list_id: string
          longitude?: number | null
          name: string
          notes?: string | null
          price_level?: number | null
          rating?: number | null
          status?: string
          status_id?: string | null
          type_ids?: string[]
          updated_at?: string
          visited_at?: string | null
        }
        Update: {
          added_by?: string
          address?: string | null
          apple_place_id?: string | null
          created_at?: string
          edit_revision?: number
          id?: string
          latitude?: number | null
          list_id?: string
          longitude?: number | null
          name?: string
          notes?: string | null
          price_level?: number | null
          rating?: number | null
          status?: string
          status_id?: string | null
          type_ids?: string[]
          updated_at?: string
          visited_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_items_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_list_items_status_id_fkey"
            columns: ["status_id"]
            isOneToOne: false
            referencedRelation: "shared_list_statuses"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_list_statuses: {
        Row: {
          created_at: string
          id: string
          list_id: string
          meaning: string
          name: string
          sort_order: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          list_id: string
          meaning?: string
          name: string
          sort_order?: number | null
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          list_id?: string
          meaning?: string
          name?: string
          sort_order?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_statuses_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_list_types: {
        Row: {
          color: string
          created_at: string
          icon: string | null
          id: string
          list_id: string
          name: string
          sort_order: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          icon?: string | null
          id?: string
          list_id: string
          name: string
          sort_order?: number | null
          user_id?: string
        }
        Update: {
          color?: string
          created_at?: string
          icon?: string | null
          id?: string
          list_id?: string
          name?: string
          sort_order?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_list_types_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shared_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_lists: {
        Row: {
          color: string
          created_at: string
          icon: string
          id: string
          name: string
          show_location: boolean
          show_notes: boolean
          show_photos: boolean
          show_price: boolean
          show_rating: boolean
          updated_at: string
          user_a: string
          user_b: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          name: string
          show_location?: boolean
          show_notes?: boolean
          show_photos?: boolean
          show_price?: boolean
          show_rating?: boolean
          updated_at?: string
          user_a: string
          user_b: string
        }
        Update: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          name?: string
          show_location?: boolean
          show_notes?: boolean
          show_photos?: boolean
          show_price?: boolean
          show_rating?: boolean
          updated_at?: string
          user_a?: string
          user_b?: string
        }
        Relationships: []
      }
      shared_photo_cleanup: {
        Row: {
          last_attempt_at: string | null
          list_id: string
          path: string
          queued_at: string
          removed_at: string | null
        }
        ComputedFields: never
        Insert: {
          last_attempt_at?: string | null
          list_id: string
          path: string
          queued_at?: string
          removed_at?: string | null
        }
        Update: {
          last_attempt_at?: string | null
          list_id?: string
          path?: string
          queued_at?: string
          removed_at?: string | null
        }
        Relationships: []
      }
      shared_photo_counts: {
        Row: {
          count: number
          item_id: string
        }
        ComputedFields: never
        Insert: {
          count: number
          item_id: string
        }
        Update: {
          count?: number
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_photo_counts_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "shared_list_items"
            referencedColumns: ["id"]
          },
        ]
      }
      terms_acceptances: {
        Row: {
          accepted_at: string
          id: string
          method: string
          privacy_version: string
          terms_version: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          id?: string
          method: string
          privacy_version: string
          terms_version: string
          user_id: string
        }
        Update: {
          accepted_at?: string
          id?: string
          method?: string
          privacy_version?: string
          terms_version?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          granted_at: string
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          granted_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      moderation_queue: {
        Row: {
          content_id: string | null
          content_type: string | null
          created_at: string | null
          description: string | null
          id: string | null
          moderator_notes: string | null
          reason: string | null
          reported_display_name: string | null
          reported_user_id: string | null
          reported_username: string | null
          reporter_id: string | null
          reporter_username: string | null
          reviewed_at: string | null
          status: string | null
          total_reports_against_user: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      ai_scan_try_consume: {
        Args: { p_daily_limit: number; p_user_id: string }
        Returns: boolean
      }
      apple_maps_try_spend: {
        Args: { p_calls: number; p_cap: number }
        Returns: boolean
      }
      apple_place_ids_visible: {
        Args: { p_ids: string[] }
        Returns: {
          apple_place_id: string
        }[]
      }
      apple_place_is_referenced: {
        Args: { p_ids: string[] }
        Returns: {
          apple_place_id: string
        }[]
      }
      auth_user_id_by_email: { Args: { p_email: string }; Returns: string }
      can_view_custom_list: {
        Args: { p_author?: string; p_list_id: string }
        Returns: boolean
      }
      can_view_profile: { Args: { profile_user_id: string }; Returns: boolean }
      claim_device_token: {
        Args: { p_platform: string; p_token: string }
        Returns: undefined
      }
      claim_referral: {
        Args: {
          p_code: string
          p_content_id?: string
          p_content_type?: string
          p_source?: string
        }
        Returns: Json
      }
      complete_account_setup: {
        Args: {
          p_display_name: string
          p_privacy_version: string
          p_terms_version: string
          p_username: string
        }
        Returns: undefined
      }
      complete_account_setup_unchecked: {
        Args: {
          p_display_name: string
          p_privacy_version: string
          p_terms_version: string
          p_username: string
        }
        Returns: undefined
      }
      convert_personal_to_shared_list: {
        Args: {
          p_copy_notes: boolean
          p_meanings: Json
          p_name: string
          p_recipient: string
          p_source: string
        }
        Returns: Json
      }
      copy_selected_shared_items: {
        Args: {
          p_items: string[]
          p_kind: string
          p_name: string
          p_partner: string
          p_request: string
          p_review: string
          p_source: string
          p_target: string
          p_viewer: string
        }
        Returns: Json
      }
      count_custom_list_field_values: {
        Args: { p_key: string; p_list_id: string }
        Returns: number
      }
      custom_list_anonymous_view: { Args: { p_list_id: string }; Returns: Json }
      delete_custom_list_field: {
        Args: { p_expected_count: number; p_key: string; p_list_id: string }
        Returns: number
      }
      export_my_list_owner_data: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      feedback_for_period: {
        Args: { p_from: string; p_to: string }
        Returns: {
          app_version: string
          category: string
          created_at: string
          id: string
          message: string
          platform: string
          submitter_key: string
        }[]
      }
      feedback_for_week: {
        Args: { p_day: string }
        Returns: {
          app_version: string
          category: string
          created_at: string
          id: string
          message: string
          platform: string
          submitter_key: string
        }[]
      }
      feedback_week_bounds: {
        Args: { p_day: string }
        Returns: {
          week_end: string
          week_start: string
        }[]
      }
      generate_referral_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_discoverable_list: { Args: { p_token: string }; Returns: Json }
      get_discovery_places: {
        Args: { p_mode?: string }
        Returns: {
          address: string
          apple_place_id: string
          avg_rating: number
          category: string
          contributor_count: number
          latitude: number
          longitude: number
          name: string
          place_id: string
          price_level: number
          rating_count: number
          saved_count: number
          type_names: string[]
        }[]
      }
      get_explore_lists: {
        Args: {
          p_limit?: number
          p_mode?: string
          p_offset?: number
          p_query?: string
        }
        Returns: {
          avatar_color: string
          avatar_emoji: string
          discovery_token: string
          display_name: string
          is_anonymous: boolean
          item_count: number
          list_icon: string
          list_id: string
          list_name: string
          user_id: string
          username: string
        }[]
      }
      get_explore_places: {
        Args: { p_mode?: string }
        Returns: {
          address: string
          apple_place_id: string
          avg_rating: number
          category: string
          contributor_count: number
          latitude: number
          longitude: number
          name: string
          place_id: string
          price_level: number
          rating_count: number
        }[]
      }
      get_list_discovery_preview: { Args: { p_list_id: string }; Returns: Json }
      get_official_collection: { Args: { p_list_id: string }; Returns: Json }
      get_official_collections: {
        Args: { p_preset?: string }
        Returns: {
          city: string
          cover: string
          description: string
          item_count: number
          list_id: string
          preset_key: string
          sort_order: number
          status: string
          title: string
        }[]
      }
      get_passport_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      get_place_comments: {
        Args: { p_mode?: string; p_place_id: string }
        Returns: {
          avatar_color: string
          avatar_emoji: string
          created_at: string
          display_name: string
          is_anonymous: boolean
          notes: string
          rating: number
          user_id: string
          username: string
        }[]
      }
      get_referral_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_color: string
          avatar_emoji: string
          display_name: string
          qualified_at: string
          signup_at: string
          status: string
          user_id: string
          username: string
        }[]
      }
      get_shared_preview: {
        Args: { p_id: string; p_type: string }
        Returns: Json
      }
      guest_collection: {
        Args: { p_limit?: number; p_list_id: string; p_offset?: number }
        Returns: Json
      }
      guest_collection_presets: {
        Args: Record<PropertyKey, never>
        Returns: {
          collection_count: number
          preset_key: string
        }[]
      }
      guest_collections: {
        Args: { p_limit?: number; p_offset?: number; p_preset?: string }
        Returns: {
          city: string
          cover: string
          description: string
          item_count: number
          list_id: string
          preset_key: string
          title: string
        }[]
      }
      guest_list: {
        Args: {
          p_limit?: number
          p_list_id: string
          p_offset?: number
          p_user_id: string
        }
        Returns: Json
      }
      guest_profile: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json
      }
      guest_search_profiles: {
        Args: { p_limit?: number; p_offset?: number; p_query: string }
        Returns: {
          avatar_color: string
          avatar_emoji: string
          display_name: string
          user_id: string
          username: string
        }[]
      }
      handle_apple_account_event: {
        Args: {
          p_event_time: string
          p_jti: string
          p_sub: string
          p_type: string
        }
        Returns: Json
      }
      has_activated: { Args: { p_user_id: string }; Returns: boolean }
      has_role: { Args: { check_role: string }; Returns: boolean }
      is_blocked_pair: { Args: { a: string; b: string }; Returns: boolean }
      is_moderation_hidden: {
        Args: { p_id: string; p_owner: string; p_type: string }
        Returns: boolean
      }
      is_moderator: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_shared_list_member: {
        Args: { _list_id: string; _user_id: string }
        Returns: boolean
      }
      jwt_session_is_live: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      lv2_date_ok: { Args: { t: string }; Returns: boolean }
      lv2_field_key_ok: { Args: { k: string }; Returns: boolean }
      lv2_fields_ok: { Args: { f: Json }; Returns: boolean }
      lv2_options_ok: { Args: { o: Json }; Returns: boolean }
      lv2_owns_list: { Args: { p_list_id: string }; Returns: boolean }
      lv2_value_fits: { Args: { def: Json; val: Json }; Returns: boolean }
      lv2_values_ok: { Args: { v: Json }; Returns: boolean }
      moderation_content_owner: {
        Args: { p_id: string; p_type: string }
        Returns: string
      }
      moderation_decide: {
        Args: { p_action: string; p_note?: string; p_report_id: string }
        Returns: Json
      }
      moderation_list_reports: {
        Args: { p_limit?: number; p_status?: string }
        Returns: Json
      }
      my_guest_visibility: { Args: Record<PropertyKey, never>; Returns: Json }
      my_official_list_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      notify_user: {
        Args: {
          p_body: string
          p_data?: Json
          p_title: string
          p_user_id: string
        }
        Returns: undefined
      }
      official_collection_guest_visibility: {
        Args: { p_list_id: string }
        Returns: boolean
      }
      official_collection_place_ids: {
        Args: { p_ids: string[] }
        Returns: string[]
      }
      otp_check_code: {
        Args: {
          p_code: string
          p_consume: boolean
          p_email: string
          p_lockout_minutes: number
          p_max_attempts: number
        }
        Returns: {
          remaining_attempts: number
          retry_after_minutes: number
          status: string
        }[]
      }
      otp_issue_code: {
        Args: {
          p_code: string
          p_email: string
          p_max_requests: number
          p_ttl_minutes: number
          p_window_minutes: number
        }
        Returns: {
          allowed: boolean
          retry_after_minutes: number
        }[]
      }
      passport_referral_count: { Args: { p_user_id: string }; Returns: number }
      prepare_shared_account_deletion: {
        Args: { p_user_id: string }
        Returns: string[]
      }
      purge_expired_place_cache: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      queue_shared_photo_orphans: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      release_device_token: {
        Args: { p_token: string; p_user_id: string }
        Returns: boolean
      }
      remove_official_collection: {
        Args: { p_list_id: string }
        Returns: undefined
      }
      report_discoverable_list: {
        Args: { p_description?: string; p_reason: string; p_token: string }
        Returns: string
      }
      review_selected_shared_items: {
        Args: {
          p_items: string[]
          p_kind: string
          p_name: string
          p_partner: string
          p_source: string
          p_target: string
          p_viewer: string
        }
        Returns: Json
      }
      save_official_collection: {
        Args: {
          p_city?: string
          p_cover?: string
          p_description: string
          p_list_id: string
          p_preset_key: string
          p_sort_order?: number
          p_title: string
        }
        Returns: undefined
      }
      seed_default_folders: { Args: { p_user_id: string }; Returns: undefined }
      send_daily_prompt: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_daily_push_test: {
        Args: { p_kind: string; p_user_id: string }
        Returns: string
      }
      send_evening_explore: { Args: { p_now?: string }; Returns: number }
      send_good_morning_fun_fact: { Args: { p_now?: string }; Returns: number }
      send_good_morning_treat: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_inactivity_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_local_time_push: {
        Args: {
          p_bodies: string[]
          p_hour: number
          p_kind: string
          p_now?: string
          p_titles: string[]
        }
        Returns: number
      }
      send_morning_explore: { Args: { p_now?: string }; Returns: number }
      send_weekly_digest: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      send_weekly_suggestions: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      set_my_guest_list_visibility: {
        Args: { p_allow: boolean; p_list_id: string }
        Returns: boolean
      }
      set_my_guest_profile_visibility: {
        Args: { p_allow: boolean }
        Returns: boolean
      }
      set_official_collection_guest_visibility: {
        Args: { p_list_id: string; p_visible: boolean }
        Returns: boolean
      }
      set_official_collection_status: {
        Args: { p_list_id: string; p_status: string }
        Returns: undefined
      }
      shared_first_status: {
        Args: { p_list: string; p_meaning: string }
        Returns: string
      }
      shared_list_image_allowed: {
        Args: { p_name: string; p_write: boolean }
        Returns: boolean
      }
      shared_photo_key: { Args: { p_url: string }; Returns: string }
      shared_photo_upload_allowed: {
        Args: { p_name: string }
        Returns: boolean
      }
      shared_status_legacy: { Args: { p_meaning: string }; Returns: string }
      social_account_discard_check: {
        Args: { p_user_id: string }
        Returns: Json
      }
      social_sign_in_ready: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      try_qualify_referral: {
        Args: { p_referred_user_id: string }
        Returns: boolean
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
