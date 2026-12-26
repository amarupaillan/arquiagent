// Generado por supabase/scripts/gen-types.ts desde las migraciones. No editar a mano.
// Regenerar: pnpm --filter @arquiagent/supabase gen:types

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      agent_action_log: {
        Row: {
          id: number;
          org_id: string;
          agent: string;
          tool: string;
          args: Json | null;
          result_summary: string | null;
          at: string;
        };
        Insert: {
          id?: number;
          org_id: string;
          agent: string;
          tool: string;
          args?: Json | null;
          result_summary?: string | null;
          at?: string;
        };
        Update: {
          id?: number;
          org_id?: string;
          agent?: string;
          tool?: string;
          args?: Json | null;
          result_summary?: string | null;
          at?: string;
        };
      };
      agent_task: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          agent: string;
          input: Json;
          status: Database["public"]["Enums"]["job_status"];
          progress: Json;
          raven_session: string | null;
          cost_usd: number | null;
          created_at: string;
          finished_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          agent: string;
          input: Json;
          status?: Database["public"]["Enums"]["job_status"];
          progress?: Json;
          raven_session?: string | null;
          cost_usd?: number | null;
          created_at?: string;
          finished_at?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string | null;
          agent?: string;
          input?: Json;
          status?: Database["public"]["Enums"]["job_status"];
          progress?: Json;
          raven_session?: string | null;
          cost_usd?: number | null;
          created_at?: string;
          finished_at?: string | null;
        };
      };
      asset: {
        Row: {
          id: string;
          org_id: string;
          kind: string;
          name: string;
          source_url: string | null;
          license: string;
          attribution: string | null;
          storage_path: string;
          sha256: string;
          meta: Json;
          provisional: boolean;
          fetched_at: string;
          created_at: string;
          license_url: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          kind: string;
          name: string;
          source_url?: string | null;
          license: string;
          attribution?: string | null;
          storage_path: string;
          sha256: string;
          meta?: Json;
          provisional?: boolean;
          fetched_at?: string;
          created_at?: string;
          license_url?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          kind?: string;
          name?: string;
          source_url?: string | null;
          license?: string;
          attribution?: string | null;
          storage_path?: string;
          sha256?: string;
          meta?: Json;
          provisional?: boolean;
          fetched_at?: string;
          created_at?: string;
          license_url?: string | null;
        };
      };
      budget: {
        Row: {
          org_id: string;
          monthly_cap_usd: number;
          batch_cap_usd: number;
          llm_monthly_cap_usd: number;
        };
        Insert: {
          org_id: string;
          monthly_cap_usd?: number;
          batch_cap_usd?: number;
          llm_monthly_cap_usd?: number;
        };
        Update: {
          org_id?: string;
          monthly_cap_usd?: number;
          batch_cap_usd?: number;
          llm_monthly_cap_usd?: number;
        };
      };
      catalog_item: {
        Row: {
          id: string;
          org_id: string;
          category: string;
          brand: string | null;
          model: string | null;
          sku: string | null;
          dims_mm: Json | null;
          requirements: Json;
          price: Json | null;
          datasheet_asset_id: string | null;
          model_asset_id: string | null;
          source_url: string | null;
          status: string;
          confirmed_by: string | null;
          created_at: string;
          name: string | null;
          family: string;
          mount: string | null;
          photo_asset_id: string | null;
          dims_source: string | null;
          source_key: string | null;
          created_by: string | null;
          tag: string | null;
          component: Json | null;
          build: Json | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          category: string;
          brand?: string | null;
          model?: string | null;
          sku?: string | null;
          dims_mm?: Json | null;
          requirements?: Json;
          price?: Json | null;
          datasheet_asset_id?: string | null;
          model_asset_id?: string | null;
          source_url?: string | null;
          status?: string;
          confirmed_by?: string | null;
          created_at?: string;
          name?: string | null;
          family?: string;
          mount?: string | null;
          photo_asset_id?: string | null;
          dims_source?: string | null;
          source_key?: string | null;
          created_by?: string | null;
          tag?: string | null;
          component?: Json | null;
          build?: Json | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          category?: string;
          brand?: string | null;
          model?: string | null;
          sku?: string | null;
          dims_mm?: Json | null;
          requirements?: Json;
          price?: Json | null;
          datasheet_asset_id?: string | null;
          model_asset_id?: string | null;
          source_url?: string | null;
          status?: string;
          confirmed_by?: string | null;
          created_at?: string;
          name?: string | null;
          family?: string;
          mount?: string | null;
          photo_asset_id?: string | null;
          dims_source?: string | null;
          source_key?: string | null;
          created_by?: string | null;
          tag?: string | null;
          component?: Json | null;
          build?: Json | null;
        };
      };
      correction: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          user_id: string;
          app: string;
          at: string;
          surface: string;
          asked: Json;
          context: Json;
          agent: Json;
          cost: Json | null;
          outcome: string;
          wrong: string | null;
          final: Json | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          user_id?: string;
          app?: string;
          at?: string;
          surface: string;
          asked: Json;
          context: Json;
          agent: Json;
          cost?: Json | null;
          outcome?: string;
          wrong?: string | null;
          final?: Json | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          user_id?: string;
          app?: string;
          at?: string;
          surface?: string;
          asked?: Json;
          context?: Json;
          agent?: Json;
          cost?: Json | null;
          outcome?: string;
          wrong?: string | null;
          final?: Json | null;
        };
      };
      cost_ledger: {
        Row: {
          id: number;
          org_id: string;
          project_id: string | null;
          source: string;
          provider: string | null;
          ref: string | null;
          usd: number;
          at: string;
        };
        Insert: {
          id?: number;
          org_id: string;
          project_id?: string | null;
          source: string;
          provider?: string | null;
          ref?: string | null;
          usd: number;
          at?: string;
        };
        Update: {
          id?: number;
          org_id?: string;
          project_id?: string | null;
          source?: string;
          provider?: string | null;
          ref?: string | null;
          usd?: number;
          at?: string;
        };
      };
      folder: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          about: string | null;
          location: string | null;
          kind: string;
          created_by: string | null;
          created_at: string;
          trashed_at: string | null;
          trashed_by: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          about?: string | null;
          location?: string | null;
          kind?: string;
          created_by?: string | null;
          created_at?: string;
          trashed_at?: string | null;
          trashed_by?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          name?: string;
          about?: string | null;
          location?: string | null;
          kind?: string;
          created_by?: string | null;
          created_at?: string;
          trashed_at?: string | null;
          trashed_by?: string | null;
        };
      };
      folder_document: {
        Row: {
          id: string;
          org_id: string;
          folder_id: string;
          class: string;
          name: string;
          storage_path: string;
          sha256: string;
          size_bytes: number;
          created_by: string | null;
          created_at: string;
          removed_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          folder_id: string;
          class: string;
          name: string;
          storage_path: string;
          sha256: string;
          size_bytes: number;
          created_by?: string | null;
          created_at?: string;
          removed_at?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          folder_id?: string;
          class?: string;
          name?: string;
          storage_path?: string;
          sha256?: string;
          size_bytes?: number;
          created_by?: string | null;
          created_at?: string;
          removed_at?: string | null;
        };
      };
      intent: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          revision_id: string;
          surface: string;
          stroke_ids: string[];
          transcript: string | null;
          selected_entity_ids: string[];
          snapshot_path: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          revision_id: string;
          surface: string;
          stroke_ids?: string[];
          transcript?: string | null;
          selected_entity_ids?: string[];
          snapshot_path?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          revision_id?: string;
          surface?: string;
          stroke_ids?: string[];
          transcript?: string | null;
          selected_entity_ids?: string[];
          snapshot_path?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
      };
      job: {
        Row: {
          id: string;
          org_id: string;
          project_id: string | null;
          type: string;
          payload: Json;
          idem_key: string | null;
          status: Database["public"]["Enums"]["job_status"];
          attempts: number;
          max_attempts: number;
          heartbeat_at: string | null;
          result: Json | null;
          error: string | null;
          created_at: string;
          finished_at: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id?: string | null;
          type: string;
          payload: Json;
          idem_key?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          attempts?: number;
          max_attempts?: number;
          heartbeat_at?: string | null;
          result?: Json | null;
          error?: string | null;
          created_at?: string;
          finished_at?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string | null;
          type?: string;
          payload?: Json;
          idem_key?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          attempts?: number;
          max_attempts?: number;
          heartbeat_at?: string | null;
          result?: Json | null;
          error?: string | null;
          created_at?: string;
          finished_at?: string | null;
        };
      };
      learned_note: {
        Row: {
          id: string;
          org_id: string;
          text: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          text: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          text?: string;
          created_by?: string | null;
          created_at?: string;
        };
      };
      library_search: {
        Row: {
          id: string;
          org_id: string;
          query: string;
          candidates: Json;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          query: string;
          candidates?: Json;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          query?: string;
          candidates?: Json;
          created_by?: string | null;
          created_at?: string;
        };
      };
      membership: {
        Row: {
          org_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["member_role"];
          display_name: string | null;
        };
        Insert: {
          org_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["member_role"];
          display_name?: string | null;
        };
        Update: {
          org_id?: string;
          user_id?: string;
          role?: Database["public"]["Enums"]["member_role"];
          display_name?: string | null;
        };
      };
      org: {
        Row: {
          id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          created_at?: string;
        };
      };
      project: {
        Row: {
          id: string;
          org_id: string;
          name: string;
          client_name: string | null;
          address: string | null;
          phase: Database["public"]["Enums"]["project_phase"];
          settings: Json;
          created_by: string | null;
          created_at: string;
          trashed_at: string | null;
          trashed_by: string | null;
          folder_id: string | null;
        };
        Insert: {
          id?: string;
          org_id: string;
          name: string;
          client_name?: string | null;
          address?: string | null;
          phase?: Database["public"]["Enums"]["project_phase"];
          settings?: Json;
          created_by?: string | null;
          created_at?: string;
          trashed_at?: string | null;
          trashed_by?: string | null;
          folder_id?: string | null;
        };
        Update: {
          id?: string;
          org_id?: string;
          name?: string;
          client_name?: string | null;
          address?: string | null;
          phase?: Database["public"]["Enums"]["project_phase"];
          settings?: Json;
          created_by?: string | null;
          created_at?: string;
          trashed_at?: string | null;
          trashed_by?: string | null;
          folder_id?: string | null;
        };
      };
      proposal: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          revision_id: string;
          intent_id: string | null;
          source: string;
          ops: Json;
          question: Json | null;
          reading: string | null;
          confidence: number | null;
          status: Database["public"]["Enums"]["proposal_status"];
          final_ops: Json | null;
          resulting_revision_id: string | null;
          model: string | null;
          latency_ms: number | null;
          cost_usd: number | null;
          decided_by: string | null;
          decided_at: string | null;
          created_at: string;
          details: Json;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          revision_id: string;
          intent_id?: string | null;
          source: string;
          ops?: Json;
          question?: Json | null;
          reading?: string | null;
          confidence?: number | null;
          status?: Database["public"]["Enums"]["proposal_status"];
          final_ops?: Json | null;
          resulting_revision_id?: string | null;
          model?: string | null;
          latency_ms?: number | null;
          cost_usd?: number | null;
          decided_by?: string | null;
          decided_at?: string | null;
          created_at?: string;
          details?: Json;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          revision_id?: string;
          intent_id?: string | null;
          source?: string;
          ops?: Json;
          question?: Json | null;
          reading?: string | null;
          confidence?: number | null;
          status?: Database["public"]["Enums"]["proposal_status"];
          final_ops?: Json | null;
          resulting_revision_id?: string | null;
          model?: string | null;
          latency_ms?: number | null;
          cost_usd?: number | null;
          decided_by?: string | null;
          decided_at?: string | null;
          created_at?: string;
          details?: Json;
        };
      };
      quote_line: {
        Row: {
          project_id: string;
          org_id: string;
          line_key: string;
          unit_price: number | null;
          line_group: string | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          project_id: string;
          org_id: string;
          line_key: string;
          unit_price?: number | null;
          line_group?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          project_id?: string;
          org_id?: string;
          line_key?: string;
          unit_price?: number | null;
          line_group?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
      };
      render_batch: {
        Row: {
          id: string;
          org_id: string;
          scheduled_at: string;
          cap_usd: number;
          status: Database["public"]["Enums"]["job_status"];
          provider: string;
          gpu_type: string | null;
          total_cost_usd: number | null;
          started_at: string | null;
          finished_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          scheduled_at: string;
          cap_usd: number;
          status?: Database["public"]["Enums"]["job_status"];
          provider?: string;
          gpu_type?: string | null;
          total_cost_usd?: number | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          scheduled_at?: string;
          cap_usd?: number;
          status?: Database["public"]["Enums"]["job_status"];
          provider?: string;
          gpu_type?: string | null;
          total_cost_usd?: number | null;
          started_at?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
      };
      render_job: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          scene_revision_id: string;
          camera_id: string;
          quality: string;
          settings: Json;
          idem_key: string;
          batch_id: string | null;
          status: string;
          est_cost_usd: number | null;
          real_cost_usd: number | null;
          provider_job_id: string | null;
          output_path: string | null;
          seconds: number | null;
          error: string | null;
          requested_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          scene_revision_id: string;
          camera_id: string;
          quality?: string;
          settings: Json;
          idem_key: string;
          batch_id?: string | null;
          status?: string;
          est_cost_usd?: number | null;
          real_cost_usd?: number | null;
          provider_job_id?: string | null;
          output_path?: string | null;
          seconds?: number | null;
          error?: string | null;
          requested_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          scene_revision_id?: string;
          camera_id?: string;
          quality?: string;
          settings?: Json;
          idem_key?: string;
          batch_id?: string | null;
          status?: string;
          est_cost_usd?: number | null;
          real_cost_usd?: number | null;
          provider_job_id?: string | null;
          output_path?: string | null;
          seconds?: number | null;
          error?: string | null;
          requested_by?: string | null;
          created_at?: string;
        };
      };
      revision: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          kind: Database["public"]["Enums"]["revision_kind"];
          seq: number;
          parent_id: string | null;
          based_on: Json;
          doc: Json;
          ops: Json;
          status: Database["public"]["Enums"]["revision_status"];
          stale: boolean;
          created_by: string | null;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          kind: Database["public"]["Enums"]["revision_kind"];
          seq: number;
          parent_id?: string | null;
          based_on?: Json;
          doc: Json;
          ops?: Json;
          status?: Database["public"]["Enums"]["revision_status"];
          stale?: boolean;
          created_by?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          kind?: Database["public"]["Enums"]["revision_kind"];
          seq?: number;
          parent_id?: string | null;
          based_on?: Json;
          doc?: Json;
          ops?: Json;
          status?: Database["public"]["Enums"]["revision_status"];
          stale?: boolean;
          created_by?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          created_at?: string;
        };
      };
      source_allowlist: {
        Row: {
          org_id: string;
          domain: string;
          purpose: string | null;
          name: string | null;
        };
        Insert: {
          org_id: string;
          domain: string;
          purpose?: string | null;
          name?: string | null;
        };
        Update: {
          org_id?: string;
          domain?: string;
          purpose?: string | null;
          name?: string | null;
        };
      };
      stroke: {
        Row: {
          id: string;
          org_id: string;
          project_id: string;
          surface: string;
          points: Json;
          tool: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          org_id: string;
          project_id: string;
          surface: string;
          points: Json;
          tool?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          project_id?: string;
          surface?: string;
          points?: Json;
          tool?: string;
          created_by?: string | null;
          created_at?: string;
        };
      };
      supplier_account: {
        Row: {
          org_id: string;
          user_id: string;
          site: string;
          login: string | null;
          catalog: string | null;
          secret: Json | null;
          state: string;
          saved_at: string | null;
          used_at: string | null;
          terms_at: string | null;
          permission: string | null;
        };
        Insert: {
          org_id: string;
          user_id?: string;
          site: string;
          login?: string | null;
          catalog?: string | null;
          secret?: Json | null;
          state?: string;
          saved_at?: string | null;
          used_at?: string | null;
          terms_at?: string | null;
          permission?: string | null;
        };
        Update: {
          org_id?: string;
          user_id?: string;
          site?: string;
          login?: string | null;
          catalog?: string | null;
          secret?: Json | null;
          state?: string;
          saved_at?: string | null;
          used_at?: string | null;
          terms_at?: string | null;
          permission?: string | null;
        };
      };
    };
    Views: {
      agent_task_costs: {
        Row: {
          id: string | null;
          org_id: string | null;
          project_id: string | null;
          cost_usd: number | null;
        };
      };
      agent_task_details: {
        Row: {
          id: string | null;
          org_id: string | null;
          project_id: string | null;
          input: Json | null;
          progress: Json | null;
          raven_session: string | null;
        };
      };
      job_details: {
        Row: {
          id: string | null;
          org_id: string | null;
          project_id: string | null;
          payload: Json | null;
          result: Json | null;
          error: string | null;
        };
      };
      proposal_costs: {
        Row: {
          id: string | null;
          org_id: string | null;
          project_id: string | null;
          model: string | null;
          latency_ms: number | null;
          cost_usd: number | null;
        };
      };
      render_batch_costs: {
        Row: {
          id: string | null;
          org_id: string | null;
          cap_usd: number | null;
          total_cost_usd: number | null;
        };
      };
      render_job_costs: {
        Row: {
          id: string | null;
          org_id: string | null;
          project_id: string | null;
          est_cost_usd: number | null;
          real_cost_usd: number | null;
        };
      };
    };
    Enums: {
      job_status: "queued" | "running" | "done" | "failed" | "cancelled";
      member_role: "admin" | "operator" | "architect" | "viewer";
      project_phase: "plano" | "levantamiento" | "maqueta" | "render" | "entregado";
      proposal_status: "pending" | "accepted" | "edited" | "rejected" | "superseded";
      revision_kind: "plan" | "survey" | "scene";
      revision_status: "draft" | "ready" | "approved";
    };
  };
};
