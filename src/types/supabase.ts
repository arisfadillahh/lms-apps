export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Role = 'ADMIN' | 'COACH' | 'CODER';

type AppInsert<Row, OptionalKeys extends keyof Row> = Omit<Row, OptionalKeys> & Partial<Pick<Row, OptionalKeys>>;

export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          username: string;
          password_hash: string;
          full_name: string;
          role: Role;
          coder_program: 'WEEKLY' | 'EKSKUL' | null;
          parent_contact_phone: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          // Coder profile fields
          birth_date: string | null;
          gender: 'MALE' | 'FEMALE' | null;
          school_name: string | null;
          school_grade: string | null;
          parent_name: string | null;
          parent_email: string | null;
          address: string | null;
          notes: string | null;
          referral_source: string | null;
          // Admin permissions (for ADMIN role only)
          admin_permissions: { menus: string[]; is_superadmin: boolean } | null;
          avatar_path: string | null;
          coach_notification_preferences: Json;
        };
        Insert: {
          id?: string;
          username: string;
          password_hash: string;
          full_name: string;
          role: Role;
          coder_program?: 'WEEKLY' | 'EKSKUL' | null;
          parent_contact_phone?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
          // Coder profile fields
          birth_date?: string | null;
          gender?: 'MALE' | 'FEMALE' | null;
          school_name?: string | null;
          school_grade?: string | null;
          parent_name?: string | null;
          parent_email?: string | null;
          address?: string | null;
          notes?: string | null;
          referral_source?: string | null;
          // Admin permissions
          admin_permissions?: { menus: string[]; is_superadmin: boolean } | null;
          coach_notification_preferences?: Json;
        };
        Update: Partial<Database['public']['Tables']['users']['Insert']>;
        Relationships: [];
      };
      issue_reports: {
        Row: {
          id: string;
          reporter_id: string | null;
          reporter_role: 'ADMIN' | 'COACH' | 'CODER';
          reporter_name: string;
          title: string;
          description: string;
          screenshot_url: string | null;
          screenshot_storage_path: string | null;
          page_url: string | null;
          user_agent: string | null;
          viewport: Json;
          status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
          priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
          admin_notes: string | null;
          resolution_summary: string | null;
          resolved_by: string | null;
          resolved_at: string | null;
          whatsapp_status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
          whatsapp_error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          reporter_id?: string | null;
          reporter_role: 'ADMIN' | 'COACH' | 'CODER';
          reporter_name: string;
          title: string;
          description: string;
          screenshot_url?: string | null;
          screenshot_storage_path?: string | null;
          page_url?: string | null;
          user_agent?: string | null;
          viewport?: Json;
          status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
          priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
          admin_notes?: string | null;
          resolution_summary?: string | null;
          resolved_by?: string | null;
          resolved_at?: string | null;
          whatsapp_status?: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
          whatsapp_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['issue_reports']['Insert']>;
        Relationships: [];
      };
      trial_class_submissions: {
        Row: {
          id: string;
          student_name: string;
          student_grade: string;
          school_name: string;
          domicile: string | null;
          parent_name: string;
          phone: string;
          email: string;
          trial_mode: 'ONLINE' | 'OFFLINE';
          notes: string | null;
          status: 'PENDING' | 'SCHEDULED' | 'CANCELLED' | 'FAILED';
          coach_id: string | null;
          scheduled_at: string | null;
          duration_minutes: number;
          status_reason: string | null;
          google_calendar_event_id: string | null;
          google_meet_url: string | null;
          assigned_at: string | null;
          assigned_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          student_name: string;
          student_grade: string;
          school_name: string;
          domicile?: string | null;
          parent_name: string;
          phone: string;
          email: string;
          trial_mode?: 'ONLINE' | 'OFFLINE';
          notes?: string | null;
          status?: 'PENDING' | 'SCHEDULED' | 'CANCELLED' | 'FAILED';
          coach_id?: string | null;
          scheduled_at?: string | null;
          duration_minutes?: number;
          status_reason?: string | null;
          google_calendar_event_id?: string | null;
          google_meet_url?: string | null;
          assigned_at?: string | null;
          assigned_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['trial_class_submissions']['Insert']>;
        Relationships: [];
      };
      trial_assessments: {
        Row: {
          id: string;
          trial_id: string;
          coach_id: string;
          status: 'DRAFT' | 'PENDING_ADMIN_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'REGISTRATION_STARTED' | 'INVOICE_CREATED' | 'PAYMENT_PENDING' | 'PAID' | 'CONVERTED';
          rubric: Json;
          quick_observations: string[];
          personalized_observation: string;
          internal_notes: string | null;
          recommended_level_id: string | null;
          recommended_class_id: string | null;
          recommendation_tags: string[];
          parent_report_content: Json | null;
          estimated_start_date: string | null;
          discount_label: string | null;
          discount_amount: number;
          base_price: number | null;
          final_price: number | null;
          pricing_id: string | null;
          payment_plan_id: string | null;
          public_token: string;
          submitted_at: string | null;
          approved_by: string | null;
          approved_at: string | null;
          published_at: string | null;
          report_sent_at: string | null;
          coder_id: string | null;
          invoice_id: string | null;
          payment_period_id: string | null;
          registration_started_at: string | null;
          payment_confirmed_at: string | null;
          converted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trial_id: string;
          coach_id: string;
          status?: 'DRAFT' | 'PENDING_ADMIN_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'REGISTRATION_STARTED' | 'INVOICE_CREATED' | 'PAYMENT_PENDING' | 'PAID' | 'CONVERTED';
          rubric?: Json;
          quick_observations?: string[];
          personalized_observation?: string;
          internal_notes?: string | null;
          recommended_level_id?: string | null;
          recommended_class_id?: string | null;
          recommendation_tags?: string[];
          parent_report_content?: Json | null;
          estimated_start_date?: string | null;
          discount_label?: string | null;
          discount_amount?: number;
          base_price?: number | null;
          final_price?: number | null;
          pricing_id?: string | null;
          payment_plan_id?: string | null;
          public_token?: string;
          submitted_at?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          published_at?: string | null;
          report_sent_at?: string | null;
          coder_id?: string | null;
          invoice_id?: string | null;
          payment_period_id?: string | null;
          registration_started_at?: string | null;
          payment_confirmed_at?: string | null;
          converted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['trial_assessments']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'trial_assessments_trial_id_fkey';
            columns: ['trial_id'];
            referencedRelation: 'trial_class_submissions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'trial_assessments_coach_id_fkey';
            columns: ['coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'trial_assessments_recommended_level_id_fkey';
            columns: ['recommended_level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'trial_assessments_recommended_class_id_fkey';
            columns: ['recommended_class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'trial_assessments_invoice_id_fkey';
            columns: ['invoice_id'];
            referencedRelation: 'invoices';
            referencedColumns: ['id'];
          },
        ];
      };
      levels: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          order_index: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          order_index: number;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['levels']['Insert']>;
        Relationships: [];
      };
      blocks: {
        Row: {
          id: string;
          level_id: string;
          name: string;
          summary: string | null;
          order_index: number;
          estimated_sessions: number | null;
          is_published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          level_id: string;
          name: string;
          summary?: string | null;
          order_index: number;
          estimated_sessions?: number | null;
          is_published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['blocks']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'blocks_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
        ];
      };
      classes: {
        Row: {
          id: string;
          name: string;
          type: 'WEEKLY' | 'EKSKUL';
          level_id: string | null;
          ekskul_lesson_plan_id: string | null;
          coach_id: string;
          schedule_day: string;
          schedule_time: string;
          zoom_link: string;
          delivery_mode: 'ONLINE' | 'OFFLINE';
          payroll_mode?: 'MITRA' | 'FULLTIME' | null;
          location_name: string | null;
          location_address: string | null;
          location_maps_url: string | null;
          parent_whatsapp_enabled: boolean;
          parent_whatsapp_class_reminder_enabled: boolean;
          parent_whatsapp_absence_enabled: boolean;
          parent_whatsapp_makeup_enabled: boolean;
          parent_whatsapp_report_enabled: boolean;
          parent_whatsapp_event_enabled: boolean;
          lifecycle_status: 'ACTIVE' | 'PAUSED' | 'ENDED' | 'CANCELLED';
          archived_at: string | null;
          start_date: string;
          end_date: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          type: 'WEEKLY' | 'EKSKUL';
          level_id?: string | null;
          ekskul_lesson_plan_id?: string | null;
          coach_id: string;
          schedule_day: string;
          schedule_time: string;
          zoom_link: string;
          delivery_mode?: 'ONLINE' | 'OFFLINE';
          payroll_mode?: 'MITRA' | 'FULLTIME' | null;
          location_name?: string | null;
          location_address?: string | null;
          location_maps_url?: string | null;
          parent_whatsapp_enabled?: boolean;
          parent_whatsapp_class_reminder_enabled?: boolean;
          parent_whatsapp_absence_enabled?: boolean;
          parent_whatsapp_makeup_enabled?: boolean;
          parent_whatsapp_report_enabled?: boolean;
          parent_whatsapp_event_enabled?: boolean;
          lifecycle_status?: 'ACTIVE' | 'PAUSED' | 'ENDED' | 'CANCELLED';
          archived_at?: string | null;
          start_date: string;
          end_date: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['classes']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'classes_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'classes_coach_id_fkey';
            columns: ['coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      class_blocks: {
        Row: {
          id: string;
          class_id: string;
          block_id: string;
          status: 'UPCOMING' | 'CURRENT' | 'COMPLETED';
          start_date: string;
          end_date: string;
          pitching_day_date: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          block_id: string;
          status?: 'UPCOMING' | 'CURRENT' | 'COMPLETED';
          start_date: string;
          end_date: string;
          pitching_day_date?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['class_blocks']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'class_blocks_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_blocks_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
        ];
      };
      lesson_revisions: {
        Row: {
          revision: number;
          source: 'lesson_templates' | 'class_lessons' | 'ekskul_lessons';
          source_id: string;
          session_id: string | null;
          content: Json;
          recorded_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      lesson_templates: {
        Row: {
          id: string;
          block_id: string;
          title: string;
          summary: string | null;
          slide_url: string | null;
          example_url: string | null;
          example_storage_path: string | null;
          order_index: number;
          estimated_meeting_count: number | null;
          make_up_instructions: string | null;
          is_archived: boolean;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          block_id: string;
          title: string;
          summary?: string | null;
          slide_url?: string | null;
          example_url?: string | null;
          example_storage_path?: string | null;
          order_index: number;
          estimated_meeting_count?: number | null;
          make_up_instructions?: string | null;
          is_archived?: boolean;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['lesson_templates']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'lesson_templates_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
        ];
      };
      sessions: {
        Row: {
          id: string;
          class_id: string;
          date_time: string;
          zoom_link_snapshot: string;
          status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
          substitute_coach_id: string | null;
          payroll_mode?: 'MITRA' | 'FULLTIME' | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          date_time: string;
          zoom_link_snapshot: string;
          status?: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
          substitute_coach_id?: string | null;
          payroll_mode?: 'MITRA' | 'FULLTIME' | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['sessions']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'sessions_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sessions_substitute_coach_id_fkey';
            columns: ['substitute_coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      class_lessons: {
        Row: {
          id: string;
          class_block_id: string;
          lesson_template_id: string | null;
          title: string;
          summary: string | null;
          order_index: number;
          session_id: string | null;
          unlock_at: string | null;
          make_up_instructions: string | null;
          slide_url: string | null;
          coach_example_url: string | null;
          coach_example_storage_path: string | null;
          is_extended: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          class_block_id: string;
          lesson_template_id?: string | null;
          title: string;
          summary?: string | null;
          order_index: number;
          session_id?: string | null;
          unlock_at?: string | null;
          make_up_instructions?: string | null;
          slide_url?: string | null;
          coach_example_url?: string | null;
          coach_example_storage_path?: string | null;
          is_extended?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['class_lessons']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'class_lessons_class_block_id_fkey';
            columns: ['class_block_id'];
            referencedRelation: 'class_blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_lessons_lesson_template_id_fkey';
            columns: ['lesson_template_id'];
            referencedRelation: 'lesson_templates';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_lessons_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
        ];
      };
      class_change_audit_logs: {
        Row: {
          id: string;
          class_id: string;
          actor_user_id: string | null;
          event_type: 'RECURRING_SCHEDULE_UPDATED' | 'LESSON_REASSIGNED' | 'HISTORY_RECONSTRUCTED';
          session_id: string | null;
          class_lesson_id: string | null;
          before_state: Json;
          after_state: Json;
          context: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          actor_user_id?: string | null;
          event_type: 'RECURRING_SCHEDULE_UPDATED' | 'LESSON_REASSIGNED' | 'HISTORY_RECONSTRUCTED';
          session_id?: string | null;
          class_lesson_id?: string | null;
          before_state?: Json;
          after_state?: Json;
          context?: string | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'class_change_audit_logs_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_change_audit_logs_actor_user_id_fkey';
            columns: ['actor_user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_change_audit_logs_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'class_change_audit_logs_class_lesson_id_fkey';
            columns: ['class_lesson_id'];
            referencedRelation: 'class_lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      lesson_extensions: {
        Row: {
          id: string;
          class_id: string;
          class_block_id: string;
          lesson_template_id: string | null;
          source_class_lesson_id: string;
          added_class_lesson_id: string;
          source_session_id: string;
          target_session_id: string | null;
          extended_by: string | null;
          extended_by_role: 'COACH' | 'ADMIN';
          reason: string;
          previous_parts: number;
          new_parts: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          class_block_id: string;
          lesson_template_id?: string | null;
          source_class_lesson_id: string;
          added_class_lesson_id: string;
          source_session_id: string;
          target_session_id?: string | null;
          extended_by?: string | null;
          extended_by_role: 'COACH' | 'ADMIN';
          reason: string;
          previous_parts: number;
          new_parts: number;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['lesson_extensions']['Insert']>;
        Relationships: [];
      };
      coder_block_progress: {
        Row: {
          id: string;
          coder_id: string;
          level_id: string;
          block_id: string;
          journey_order: number;
          status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
          completed_at: string | null;
          completion_source: 'MANUAL' | 'ASSESSMENT' | null;
          deferred_after_class: boolean;
          entry_lesson_position: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          coder_id: string;
          level_id: string;
          block_id: string;
          journey_order: number;
          status?: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';
          completed_at?: string | null;
          completion_source?: 'MANUAL' | 'ASSESSMENT' | null;
          deferred_after_class?: boolean;
          entry_lesson_position?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coder_block_progress']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'coder_block_progress_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'coder_block_progress_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'coder_block_progress_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
        ];
      };
      coder_level_progressions: {
        Row: {
          id: string;
          coder_id: string;
          source_level_id: string;
          target_level_id: string | null;
          source_class_id: string;
          source_enrollment_id: string;
          target_class_id: string | null;
          target_enrollment_id: string | null;
          status: 'WAITING_PLACEMENT' | 'PLACED' | 'PROGRAM_COMPLETED' | 'CANCELLED';
          completed_at: string;
          placed_at: string | null;
          placed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          coder_id: string;
          source_level_id: string;
          target_level_id?: string | null;
          source_class_id: string;
          source_enrollment_id: string;
          target_class_id?: string | null;
          target_enrollment_id?: string | null;
          status: 'WAITING_PLACEMENT' | 'PLACED' | 'PROGRAM_COMPLETED' | 'CANCELLED';
          completed_at?: string;
          placed_at?: string | null;
          placed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coder_level_progressions']['Insert']>;
        Relationships: [];
      };
      enrollments: {
        Row: {
          id: string;
          class_id: string;
          coder_id: string;
          enrolled_at: string;
          ended_at: string | null;
          exit_reason: 'TRANSFERRED' | 'INACTIVE' | 'COMPLETED' | null;
          status: 'ACTIVE' | 'INACTIVE';
          updated_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          coder_id: string;
          enrolled_at?: string;
          ended_at?: string | null;
          exit_reason?: 'TRANSFERRED' | 'INACTIVE' | 'COMPLETED' | null;
          status?: 'ACTIVE' | 'INACTIVE';
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['enrollments']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'enrollments_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'enrollments_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      enrollment_transfers: {
        Row: {
          id: string;
          coder_id: string;
          from_class_id: string;
          to_class_id: string;
          source_enrollment_id: string | null;
          target_enrollment_id: string | null;
          effective_at: string;
          reason: string;
          transferred_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          coder_id: string;
          from_class_id: string;
          to_class_id: string;
          source_enrollment_id?: string | null;
          target_enrollment_id?: string | null;
          effective_at: string;
          reason: string;
          transferred_by?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['enrollment_transfers']['Insert']>;
        Relationships: [];
      };
      class_lifecycle_changes: {
        Row: {
          id: string;
          class_id: string;
          previous_status: string;
          new_status: string;
          changed_by: string | null;
          cancelled_session_count: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          previous_status: string;
          new_status: string;
          changed_by?: string | null;
          cancelled_session_count?: number;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['class_lifecycle_changes']['Insert']>;
        Relationships: [];
      };
      attendance: {
        Row: {
          id: string;
          session_id: string;
          coder_id: string;
          status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT';
          reason: string | null;
          make_up_task_created: boolean;
          recorded_by: string;
          recorded_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          coder_id: string;
          status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT';
          reason?: string | null;
          make_up_task_created?: boolean;
          recorded_by: string;
          recorded_at?: string;
        };
        Update: Partial<Database['public']['Tables']['attendance']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'attendance_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attendance_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'attendance_recorded_by_fkey';
            columns: ['recorded_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      make_up_tasks: {
        Row: {
          id: string;
          attendance_id: string;
          coder_id: string;
          session_id: string;
          class_lesson_id: string | null;
          due_date: string;
          status: 'PENDING_UPLOAD' | 'SUBMITTED' | 'REVIEWED';
          instructions: string | null;
          submission_files: Json | null;
          submitted_at: string | null;
          reviewed_by_coach_id: string | null;
          reviewed_at: string | null;
          feedback: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          attendance_id: string;
          coder_id: string;
          session_id: string;
          class_lesson_id?: string | null;
          due_date: string;
          status?: 'PENDING_UPLOAD' | 'SUBMITTED' | 'REVIEWED';
          instructions?: string | null;
          submission_files?: Json | null;
          submitted_at?: string | null;
          reviewed_by_coach_id?: string | null;
          reviewed_at?: string | null;
          feedback?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['make_up_tasks']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'make_up_tasks_attendance_id_fkey';
            columns: ['attendance_id'];
            referencedRelation: 'attendance';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'make_up_tasks_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'make_up_tasks_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'make_up_tasks_class_lesson_id_fkey';
            columns: ['class_lesson_id'];
            referencedRelation: 'class_lessons';
            referencedColumns: ['id'];
          },
        ];
      };
      coach_leave_requests: {
        Row: {
          id: string;
          coach_id: string;
          session_id: string;
          status: 'PENDING' | 'APPROVED' | 'REJECTED';
          note: string | null;
          substitute_coach_id: string | null;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          coach_id: string;
          session_id: string;
          status?: 'PENDING' | 'APPROVED' | 'REJECTED';
          note?: string | null;
          substitute_coach_id?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coach_leave_requests']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'coach_leave_requests_coach_id_fkey';
            columns: ['coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'coach_leave_requests_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'coach_leave_requests_substitute_coach_id_fkey';
            columns: ['substitute_coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'coach_leave_requests_approved_by_fkey';
            columns: ['approved_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      exkul_session_competencies: {
        Row: {
          id: string;
          session_id: string;
          competencies: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          competencies: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['exkul_session_competencies']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'exkul_session_competencies_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
        ];
      };
      materials: {
        Row: {
          id: string;
          class_id: string;
          session_id: string | null;
          block_id: string | null;
          title: string;
          description: string | null;
          file_url: string | null;
          coach_note: string | null;
          visible_from_session_id: string | null;
          uploaded_by_user_id: string;
          uploaded_by_role: Role;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          session_id?: string | null;
          block_id?: string | null;
          title: string;
          description?: string | null;
          file_url?: string | null;
          coach_note?: string | null;
          visible_from_session_id?: string | null;
          uploaded_by_user_id: string;
          uploaded_by_role: Role;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['materials']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'materials_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'materials_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'materials_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
        ];
      };
      rubric_templates: {
        Row: {
          id: string;
          class_type: 'WEEKLY' | 'EKSKUL';
          level_id: string | null;
          competencies: Json;
          positive_characters: string[];
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_type: 'WEEKLY' | 'EKSKUL';
          level_id?: string | null;
          competencies: Json;
          positive_characters: string[];
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['rubric_templates']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'rubric_templates_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rubric_templates_created_by_fkey';
            columns: ['created_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      rubric_submissions: {
        Row: {
          id: string;
          class_id: string;
          coder_id: string;
          block_id: string | null;
          semester_tag: string | null;
          rubric_template_id: string;
          grades: Json;
          positive_character_chosen: string[];
          narrative: string;
          submitted_by: string;
          submitted_at: string;
          updated_at: string;
          status: 'DRAFT' | 'FINAL';
        };
        Insert: {
          id?: string;
          class_id: string;
          coder_id: string;
          block_id?: string | null;
          semester_tag?: string | null;
          rubric_template_id: string;
          grades: Json;
          positive_character_chosen: string[];
          narrative: string;
          submitted_by: string;
          submitted_at?: string;
          updated_at?: string;
          status?: 'DRAFT' | 'FINAL';
        };
        Update: Partial<Database['public']['Tables']['rubric_submissions']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'rubric_submissions_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rubric_submissions_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rubric_submissions_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rubric_submissions_rubric_template_id_fkey';
            columns: ['rubric_template_id'];
            referencedRelation: 'rubric_templates';
            referencedColumns: ['id'];
          },
        ];
      };
      pitching_day_reports: {
        Row: {
          id: string;
          rubric_submission_id: string;
          pdf_url: string;
          storage_path: string;
          generated_at: string;
          sent_via_whatsapp: boolean;
          sent_to_parent_at: string | null;
        };
        Insert: {
          id?: string;
          rubric_submission_id: string;
          pdf_url: string;
          storage_path: string;
          generated_at?: string;
          sent_via_whatsapp?: boolean;
          sent_to_parent_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['pitching_day_reports']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'pitching_day_reports_submission_id_fkey';
            columns: ['rubric_submission_id'];
            referencedRelation: 'rubric_submissions';
            referencedColumns: ['id'];
          },
        ];
      };
      whatsapp_message_logs: {
        Row: {
          id: string;
          category: 'PARENT_ABSENT' | 'REPORT_SEND' | 'REMINDER';
          payload: Json;
          response: Json | null;
          status: 'QUEUED' | 'SENT' | 'FAILED';
          created_at: string;
          processed_at: string | null;
        };
        Insert: {
          id?: string;
          category: 'PARENT_ABSENT' | 'REPORT_SEND' | 'REMINDER';
          payload: Json;
          response?: Json | null;
          status?: 'QUEUED' | 'SENT' | 'FAILED';
          created_at?: string;
          processed_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['whatsapp_message_logs']['Insert']>;
        Relationships: [];
      };
      software: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          version: string | null;
          installation_url: string | null;
          installation_instructions: string | null;
          minimum_specs: Json | null;
          access_info: string | null;
          icon_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          version?: string | null;
          installation_url?: string | null;
          installation_instructions?: string | null;
          minimum_specs?: Json | null;
          access_info?: string | null;
          icon_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['software']['Insert']>;
        Relationships: [];
      };
      block_software: {
        Row: {
          id: string;
          block_id: string;
          software_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          block_id: string;
          software_id: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['block_software']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'block_software_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'block_software_software_id_fkey';
            columns: ['software_id'];
            referencedRelation: 'software';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_plans: {
        Row: {
          id: string;
          name: string;
          duration_months: number;
          discount_percent: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          duration_months: number;
          discount_percent?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['payment_plans']['Insert']>;
        Relationships: [];
      };
      pricing: {
        Row: {
          id: string;
          level_id: string;
          mode: 'ONLINE' | 'OFFLINE';
          base_price_monthly: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          level_id: string;
          mode: 'ONLINE' | 'OFFLINE';
          base_price_monthly: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['pricing']['Insert']>;
        Relationships: [];
      };
      coder_payment_periods: {
        Row: {
          id: string;
          coder_id: string;
          class_id: string;
          payment_plan_id: string;
          pricing_id: string;
          start_date: string;
          end_date: string;
          total_amount: number;
          status: 'ACTIVE' | 'EXPIRED';
          created_at: string;
        };
        Insert: {
          id?: string;
          coder_id: string;
          class_id: string;
          payment_plan_id: string;
          pricing_id: string;
          start_date: string;
          end_date: string;
          total_amount: number;
          status?: 'ACTIVE' | 'EXPIRED';
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['coder_payment_periods']['Insert']>;
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          payment_period_id: string;
          amount: number;
          payment_date: string;
          payment_method: string | null;
          notes: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          payment_period_id: string;
          amount: number;
          payment_date?: string;
          payment_method?: string | null;
          notes?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['payments']['Insert']>;
        Relationships: [];
      };
      payment_reminders: {
        Row: {
          id: string;
          payment_period_id: string;
          reminder_type: 'H-7' | 'H-3' | 'H-1' | 'EXPIRED';
          sent_at: string;
          status: 'SENT' | 'FAILED';
        };
        Insert: {
          id?: string;
          payment_period_id: string;
          reminder_type: 'H-7' | 'H-3' | 'H-1' | 'EXPIRED';
          sent_at?: string;
          status?: 'SENT' | 'FAILED';
        };
        Update: Partial<Database['public']['Tables']['payment_reminders']['Insert']>;
        Relationships: [];
      };
      ekskul_lesson_plans: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          total_lessons: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          total_lessons?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['ekskul_lesson_plans']['Insert']>;
        Relationships: [];
      };
      ekskul_plan_software: {
        Row: {
          plan_id: string;
          software_id: string;
        };
        Insert: {
          plan_id: string;
          software_id: string;
        };
        Update: Partial<Database['public']['Tables']['ekskul_plan_software']['Insert']>;
        Relationships: [
          {
            foreignKeyName: "ekskul_plan_software_plan_id_fkey";
            columns: ["plan_id"];
            referencedRelation: "ekskul_lesson_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ekskul_plan_software_software_id_fkey";
            columns: ["software_id"];
            referencedRelation: "software";
            referencedColumns: ["id"];
          }
        ];
      };
      ekskul_lessons: {
        Row: {
          id: string;
          plan_id: string;
          title: string;
          summary: string | null;
          slide_url: string | null;
          example_url: string | null;
          make_up_instructions: string | null;
          order_index: number;
          estimated_meetings: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          plan_id: string;
          title: string;
          summary?: string | null;
          slide_url?: string | null;
          example_url?: string | null;
          make_up_instructions?: string | null;
          order_index: number;
          estimated_meetings?: number;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['ekskul_lessons']['Insert']>;
        Relationships: [];
      };
      lesson_reports: {
        Row: {
          id: string;
          lesson_template_id: string;
          coach_id: string;
          report_type: string;
          description: string;
          status: 'PENDING' | 'REVIEWED' | 'RESOLVED';
          created_at: string;
        };
        Insert: {
          id?: string;
          lesson_template_id: string;
          coach_id: string;
          report_type: string;
          description: string;
          status?: 'PENDING' | 'REVIEWED' | 'RESOLVED';
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['lesson_reports']['Insert']>;
        Relationships: [];
      };
      block_reports: {
        Row: {
          id: string;
          class_id: string;
          block_id: string | null;
          coder_id: string;
          status: 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'SENT';
          report_period_type: 'BLOCK' | 'EKSKUL_MIDTERM';
          report_cycle_id: string | null;
          average_score: number | null;
          grade: string | null;
          is_ai_generated: boolean;
          coach_id_snapshot: string | null;
          coach_name_snapshot: string | null;
          sent_via_whatsapp: boolean;
          sent_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          block_id?: string | null;
          coder_id: string;
          status?: 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'SENT';
          report_period_type?: 'BLOCK' | 'EKSKUL_MIDTERM';
          report_cycle_id?: string | null;
          average_score?: number | null;
          grade?: string | null;
          is_ai_generated?: boolean;
          coach_id_snapshot?: string | null;
          coach_name_snapshot?: string | null;
          sent_via_whatsapp?: boolean;
          sent_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['block_reports']['Insert']>;
        Relationships: [
          {
            foreignKeyName: "block_reports_class_id_fkey";
            columns: ["class_id"];
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "block_reports_block_id_fkey";
            columns: ["block_id"];
            referencedRelation: "blocks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "block_reports_coder_id_fkey";
            columns: ["coder_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          }
        ];
      };
      ekskul_report_cycles: {
        Row: {
          id: string;
          class_id: string;
          report_type: 'MIDTERM';
          cutoff_at: string;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          class_id: string;
          report_type?: 'MIDTERM';
          cutoff_at: string;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['ekskul_report_cycles']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'ekskul_report_cycles_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ekskul_report_cycles_created_by_fkey';
            columns: ['created_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      block_report_descriptions: {
        Row: {
          id: string;
          report_id: string;
          criteria_id: string;
          score: number | null;
          description: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          report_id: string;
          criteria_id: string;
          score?: number | null;
          description?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['block_report_descriptions']['Insert']>;
        Relationships: [
          {
            foreignKeyName: "block_report_descriptions_report_id_fkey";
            columns: ["report_id"];
            referencedRelation: "block_reports";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "block_report_descriptions_criteria_id_fkey";
            columns: ["criteria_id"];
            referencedRelation: "evaluation_criteria";
            referencedColumns: ["id"];
          }
        ];
      };
      evaluation_criteria: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          order_index: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          order_index?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['evaluation_criteria']['Insert']>;
        Relationships: [];
      };
      lesson_evaluations: {
        Row: {
          id: string;
          session_id: string;
          coder_id: string;
          criteria_id: string;
          score: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          coder_id: string;
          criteria_id: string;
          score: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['lesson_evaluations']['Insert']>;
        Relationships: [
          {
            foreignKeyName: "lesson_evaluations_session_id_fkey";
            columns: ["session_id"];
            referencedRelation: "sessions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_evaluations_coder_id_fkey";
            columns: ["coder_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_evaluations_criteria_id_fkey";
            columns: ["criteria_id"];
            referencedRelation: "evaluation_criteria";
            referencedColumns: ["id"];
          }
        ];
      };
      block_evaluation_templates: {
        Row: {
          id: string;
          level_id: string | null;
          questions: { id: string; question: string; placeholder?: string | null }[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          level_id?: string | null;
          questions: { id: string; question: string; placeholder?: string | null }[];
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['block_evaluation_templates']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'block_evaluation_templates_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
        ];
      };
      block_evaluations: {
        Row: {
          id: string;
          coder_id: string;
          class_id: string;
          block_id: string;
          session_id: string;
          template_id: string | null;
          answers: Record<string, string>;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          coder_id: string;
          class_id: string;
          block_id: string;
          session_id: string;
          template_id?: string | null;
          answers: Record<string, string>;
          submitted_at?: string;
        };
        Update: Partial<Database['public']['Tables']['block_evaluations']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'block_evaluations_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'block_evaluations_class_id_fkey';
            columns: ['class_id'];
            referencedRelation: 'classes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'block_evaluations_block_id_fkey';
            columns: ['block_id'];
            referencedRelation: 'blocks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'block_evaluations_session_id_fkey';
            columns: ['session_id'];
            referencedRelation: 'sessions';
            referencedColumns: ['id'];
          },
        ];
      };
      extra_class_series: {
        Row: {
          id: string;
          starts_on: string;
          ends_before: string | null;
          start_time: string;
          duration_minutes: number;
          capacity: number;
          coach_id: string;
          level_id: string | null;
          created_at: string;
        };
        Insert: AppInsert<Database['public']['Tables']['extra_class_series']['Row'], 'id' | 'ends_before' | 'level_id' | 'created_at'>;
        Update: Partial<Database['public']['Tables']['extra_class_series']['Row']>;
        Relationships: [
          {
            foreignKeyName: 'extra_class_series_coach_id_fkey';
            columns: ['coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_series_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
        ];
      };
      extra_class_slots: {
        Row: {
          id: string;
          series_id: string;
          occurrence_date: string;
          starts_at: string;
          duration_minutes: number;
          capacity: number;
          coach_id: string;
          level_id: string | null;
          cancelled_at: string | null;
        };
        Insert: AppInsert<Database['public']['Tables']['extra_class_slots']['Row'], 'id' | 'level_id' | 'cancelled_at'>;
        Update: Partial<Database['public']['Tables']['extra_class_slots']['Row']>;
        Relationships: [
          {
            foreignKeyName: 'extra_class_slots_series_id_fkey';
            columns: ['series_id'];
            referencedRelation: 'extra_class_series';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_slots_coach_id_fkey';
            columns: ['coach_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_slots_level_id_fkey';
            columns: ['level_id'];
            referencedRelation: 'levels';
            referencedColumns: ['id'];
          },
        ];
      };
      extra_class_bookings: {
        Row: {
          id: string;
          slot_id: string;
          attendance_id: string;
          coder_id: string;
          lesson_title: string;
          slide_url: string | null;
          status: 'BOOKED' | 'PRESENT' | 'ABSENT' | 'CANCELLED' | 'UNRECORDED';
          created_at: string;
          marked_at: string | null;
          marked_by: string | null;
          notified_start: string | null;
        };
        Insert: AppInsert<Database['public']['Tables']['extra_class_bookings']['Row'], 'id' | 'slide_url' | 'status' | 'created_at' | 'marked_at' | 'marked_by' | 'notified_start'>;
        Update: Partial<Database['public']['Tables']['extra_class_bookings']['Row']>;
        Relationships: [
          {
            foreignKeyName: 'extra_class_bookings_slot_id_fkey';
            columns: ['slot_id'];
            referencedRelation: 'extra_class_slots';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_bookings_attendance_id_fkey';
            columns: ['attendance_id'];
            referencedRelation: 'attendance';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_bookings_coder_id_fkey';
            columns: ['coder_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'extra_class_bookings_marked_by_fkey';
            columns: ['marked_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    // Supabase's generated empty view map is required for relationship inference.
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    Views: {};
    Functions: {
      finalize_coder_level: {
        Args: { p_coder_id: string; p_source_level_id: string; p_source_class_id: string };
        Returns: Array<{ progression_id: string; progression_status: 'WAITING_PLACEMENT' | 'PLACED' | 'PROGRAM_COMPLETED' | 'CANCELLED'; target_level_id: string | null; created_now: boolean }>;
      };
      place_coder_level_progression: {
        Args: { p_progression_id: string; p_target_class_id: string; p_admin_id: string };
        Returns: Array<{ target_enrollment_id: string; placed_now: boolean }>;
      };
      extra_class_availability: { Args: Record<PropertyKey, never>; Returns: Array<{
          id: string; starts_at: string; duration_minutes: number; level_id: string | null; coach_name: string; available: number;
        }> };
      extra_class_tick: { Args: Record<PropertyKey, never>; Returns: undefined };
      extra_class_claim_coach_push: {
        Args: { p_booking?: string };
        Returns: Array<{
          notification_id: string;
          user_id: string;
          title: string;
          message: string;
          action_url: string;
        }>;
      };
      extra_class_admin_series: {
        Args: {
          p_previous: string | null; p_starts_on: string; p_start_time: string | null; p_duration: number | null;
          p_capacity: number | null; p_coach: string | null; p_level: string | null; p_stop: boolean;
        };
        Returns: undefined;
      };
      extra_class_admin_slot: {
        Args: {
          p_slot: string; p_starts_at: string | null; p_duration: number | null; p_capacity: number | null;
          p_coach: string | null; p_cancel: boolean;
        };
        Returns: undefined;
      };
      extra_class_book: {
        Args: { p_coder: string; p_slot: string; p_attendance: string; p_lesson_title: string; p_slide_url: string | null };
        Returns: string;
      };
      extra_class_cancel_booking: { Args: { p_coder: string; p_booking: string }; Returns: undefined };
      extra_class_mark: { Args: { p_coach: string; p_booking: string; p_present: boolean }; Returns: undefined };
    };
    Enums: {
      block_report_status_enum: 'DRAFT' | 'PUBLISHED' | 'SENT';
    };
  };
}

export type Tables = Database['public']['Tables'];

export type TableName = keyof Tables;

export type TablesInsert<TName extends TableName> = Tables[TName]['Insert'];

export type TablesRow<TName extends TableName> = Tables[TName]['Row'];

export type TablesUpdate<TName extends TableName> = Tables[TName]['Update'];
