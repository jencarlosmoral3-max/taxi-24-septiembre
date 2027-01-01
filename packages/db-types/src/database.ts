
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "app_config": {
                  Row: {
                    "base_cents": number,"id": boolean,"long_stop_s": number,"min_android_version_code": number,"min_fare_cents": number,"offer_ttl_s": number,"per_km_cents": number,"per_min_cents": number,"ride_ttl_s": number,"search_radius_m": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_cents": number,"id"?: boolean,"long_stop_s"?: number,"min_android_version_code"?: number,"min_fare_cents": number,"offer_ttl_s"?: number,"per_km_cents": number,"per_min_cents": number,"ride_ttl_s": number,"search_radius_m": number,"updated_at"?: string
                  }
                  Update: {
                    "base_cents"?: number,"id"?: boolean,"long_stop_s"?: number,"min_android_version_code"?: number,"min_fare_cents"?: number,"offer_ttl_s"?: number,"per_km_cents"?: number,"per_min_cents"?: number,"ride_ttl_s"?: number,"search_radius_m"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"config_audit": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"id": number,"new": Json | null,"old": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new"?: Json | null,"old"?: Json | null
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"id"?: never,"new"?: Json | null,"old"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "config_audit_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"driver_documents": {
                  Row: {
                    "created_at": string,"driver_id": string,"id": string,"reason": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["document_status"],"storage_path": string,"type": Database["public"]['Enums']["document_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"driver_id": string,"id"?: string,"reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["document_status"],"storage_path": string,"type": Database["public"]['Enums']["document_type"]
                  }
                  Update: {
                    "created_at"?: string,"driver_id"?: string,"id"?: string,"reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["document_status"],"storage_path"?: string,"type"?: Database["public"]['Enums']["document_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_documents_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["profile_id"]
    },{
      foreignKeyName: "driver_documents_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"driver_locations": {
                  Row: {
                    "driver_id": string,"heading": number | null,"is_online": boolean,"location": unknown,"speed": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "driver_id": string,"heading"?: number | null,"is_online"?: boolean,"location": unknown,"speed"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "driver_id"?: string,"heading"?: number | null,"is_online"?: boolean,"location"?: unknown,"speed"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_locations_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: true
      referencedRelation: "drivers"
      referencedColumns: ["profile_id"]
    }
                  ]
                },"drivers": {
                  Row: {
                    "approved_at": string | null,"ci_number": string | null,"created_at": string,"license_number": string | null,"profile_id": string,"rejected_reason": string | null,"status": Database["public"]['Enums']["driver_status"],"union_member_number": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"ci_number"?: string | null,"created_at"?: string,"license_number"?: string | null,"profile_id": string,"rejected_reason"?: string | null,"status"?: Database["public"]['Enums']["driver_status"],"union_member_number"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "approved_at"?: string | null,"ci_number"?: string | null,"created_at"?: string,"license_number"?: string | null,"profile_id"?: string,"rejected_reason"?: string | null,"status"?: Database["public"]['Enums']["driver_status"],"union_member_number"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drivers_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"fare_rates": {
                  Row: {
                    "base_cents": number,"kind": Database["public"]['Enums']["vehicle_kind"],"min_fare_cents": number,"per_km_cents": number,"per_min_cents": number,"updated_at": string,"zone": Database["public"]['Enums']["fare_zone"]
                  }
                  ComputedFields: never
                  Insert: {
                    "base_cents": number,"kind": Database["public"]['Enums']["vehicle_kind"],"min_fare_cents": number,"per_km_cents": number,"per_min_cents": number,"updated_at"?: string,"zone": Database["public"]['Enums']["fare_zone"]
                  }
                  Update: {
                    "base_cents"?: number,"kind"?: Database["public"]['Enums']["vehicle_kind"],"min_fare_cents"?: number,"per_km_cents"?: number,"per_min_cents"?: number,"updated_at"?: string,"zone"?: Database["public"]['Enums']["fare_zone"]
                  }
                  Relationships: [
                    
                  ]
                },"fare_zones": {
                  Row: {
                    "area": unknown,"id": string,"kind": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area": unknown,"id"?: string,"kind": string,"name": string
                  }
                  Update: {
                    "area"?: unknown,"id"?: string,"kind"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_path": string | null,"created_at": string,"deleted_at": string | null,"full_name": string | null,"id": string,"push_token": string | null,"rating_avg": number | null,"rating_count": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"full_name"?: string | null,"id": string,"push_token"?: string | null,"rating_avg"?: number | null,"rating_count"?: number,"updated_at"?: string
                  }
                  Update: {
                    "avatar_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"full_name"?: string | null,"id"?: string,"push_token"?: string | null,"rating_avg"?: number | null,"rating_count"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ratings": {
                  Row: {
                    "comment": string | null,"created_at": string,"id": string,"ratee_id": string,"rater_id": string,"ride_id": string,"stars": number
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string | null,"created_at"?: string,"id"?: string,"ratee_id": string,"rater_id": string,"ride_id": string,"stars": number
                  }
                  Update: {
                    "comment"?: string | null,"created_at"?: string,"id"?: string,"ratee_id"?: string,"rater_id"?: string,"ride_id"?: string,"stars"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ratings_ratee_id_fkey"
      columns: ["ratee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ratings_rater_id_fkey"
      columns: ["rater_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ratings_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_messages": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"ride_id": string,"sender_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id": string,"ride_id": string,"sender_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"ride_id"?: string,"sender_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_messages_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ride_messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_offers": {
                  Row: {
                    "created_at": string,"driver_id": string,"expires_at": string,"id": string,"price_cents": number,"ride_id": string,"status": Database["public"]['Enums']["offer_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"driver_id": string,"expires_at": string,"id"?: string,"price_cents": number,"ride_id": string,"status"?: Database["public"]['Enums']["offer_status"]
                  }
                  Update: {
                    "created_at"?: string,"driver_id"?: string,"expires_at"?: string,"id"?: string,"price_cents"?: number,"ride_id"?: string,"status"?: Database["public"]['Enums']["offer_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_offers_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["profile_id"]
    },{
      foreignKeyName: "ride_offers_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"ride_track_points": {
                  Row: {
                    "location": unknown,"recorded_at": string,"ride_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "location": unknown,"recorded_at": string,"ride_id": string
                  }
                  Update: {
                    "location"?: unknown,"recorded_at"?: string,"ride_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ride_track_points_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    }
                  ]
                },"rides": {
                  Row: {
                    "accepted_offer_id": string | null,"assigned_at": string | null,"cancel_reason": string | null,"cancelled_at": string | null,"comment": string | null,"completed_at": string | null,"created_at": string,"destination": unknown,"destination_text": string | null,"driver_arrived_at": string | null,"driver_id": string | null,"expires_at": string,"fare_raises": number,"fare_zone": Database["public"]['Enums']["fare_zone"],"final_fare_cents": number | null,"id": string,"offered_fare_cents": number,"origin": unknown,"origin_text": string | null,"passenger_count": number,"passenger_id": string,"payment_method": string | null,"service_kind": Database["public"]['Enums']["vehicle_kind"],"started_at": string | null,"status": Database["public"]['Enums']["ride_status"],"vehicle_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_offer_id"?: string | null,"assigned_at"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"comment"?: string | null,"completed_at"?: string | null,"created_at"?: string,"destination": unknown,"destination_text"?: string | null,"driver_arrived_at"?: string | null,"driver_id"?: string | null,"expires_at": string,"fare_raises"?: number,"fare_zone"?: Database["public"]['Enums']["fare_zone"],"final_fare_cents"?: number | null,"id"?: string,"offered_fare_cents": number,"origin": unknown,"origin_text"?: string | null,"passenger_count"?: number,"passenger_id": string,"payment_method"?: string | null,"service_kind"?: Database["public"]['Enums']["vehicle_kind"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["ride_status"],"vehicle_id"?: string | null
                  }
                  Update: {
                    "accepted_offer_id"?: string | null,"assigned_at"?: string | null,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"comment"?: string | null,"completed_at"?: string | null,"created_at"?: string,"destination"?: unknown,"destination_text"?: string | null,"driver_arrived_at"?: string | null,"driver_id"?: string | null,"expires_at"?: string,"fare_raises"?: number,"fare_zone"?: Database["public"]['Enums']["fare_zone"],"final_fare_cents"?: number | null,"id"?: string,"offered_fare_cents"?: number,"origin"?: unknown,"origin_text"?: string | null,"passenger_count"?: number,"passenger_id"?: string,"payment_method"?: string | null,"service_kind"?: Database["public"]['Enums']["vehicle_kind"],"started_at"?: string | null,"status"?: Database["public"]['Enums']["ride_status"],"vehicle_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rides_accepted_offer_fk"
      columns: ["accepted_offer_id"]
isOneToOne: false
      referencedRelation: "ride_offers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rides_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["profile_id"]
    },{
      foreignKeyName: "rides_passenger_id_fkey"
      columns: ["passenger_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rides_vehicle_id_fkey"
      columns: ["vehicle_id"]
isOneToOne: false
      referencedRelation: "vehicles"
      referencedColumns: ["id"]
    }
                  ]
                },"service_kinds": {
                  Row: {
                    "kind": Database["public"]['Enums']["vehicle_kind"],"max_passengers": number,"pickup_free_m": number,"search_radius_m": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "kind": Database["public"]['Enums']["vehicle_kind"],"max_passengers": number,"pickup_free_m": number,"search_radius_m": number,"updated_at"?: string
                  }
                  Update: {
                    "kind"?: Database["public"]['Enums']["vehicle_kind"],"max_passengers"?: number,"pickup_free_m"?: number,"search_radius_m"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sos_events": {
                  Row: {
                    "client_event_id": string | null,"created_at": string,"handled_at": string | null,"handled_by": string | null,"id": string,"location": unknown,"ride_id": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_event_id"?: string | null,"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"location"?: unknown,"ride_id"?: string | null,"user_id": string
                  }
                  Update: {
                    "client_event_id"?: string | null,"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"location"?: unknown,"ride_id"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sos_events_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_events_ride_id_fkey"
      columns: ["ride_id"]
isOneToOne: false
      referencedRelation: "rides"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sos_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"vehicles": {
                  Row: {
                    "brand": string | null,"color": string | null,"created_at": string,"driver_id": string,"id": string,"inspection_expires_at": string | null,"kind": Database["public"]['Enums']["vehicle_kind"],"model": string | null,"owner_name": string | null,"ownership": Database["public"]['Enums']["vehicle_ownership"],"plate": string,"proposed_inspection_expires_at": string | null,"proposed_soat_expires_at": string | null,"ruat": string | null,"soat_expires_at": string | null,"updated_at": string,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "brand"?: string | null,"color"?: string | null,"created_at"?: string,"driver_id": string,"id"?: string,"inspection_expires_at"?: string | null,"kind"?: Database["public"]['Enums']["vehicle_kind"],"model"?: string | null,"owner_name"?: string | null,"ownership"?: Database["public"]['Enums']["vehicle_ownership"],"plate": string,"proposed_inspection_expires_at"?: string | null,"proposed_soat_expires_at"?: string | null,"ruat"?: string | null,"soat_expires_at"?: string | null,"updated_at"?: string,"year"?: number | null
                  }
                  Update: {
                    "brand"?: string | null,"color"?: string | null,"created_at"?: string,"driver_id"?: string,"id"?: string,"inspection_expires_at"?: string | null,"kind"?: Database["public"]['Enums']["vehicle_kind"],"model"?: string | null,"owner_name"?: string | null,"ownership"?: Database["public"]['Enums']["vehicle_ownership"],"plate"?: string,"proposed_inspection_expires_at"?: string | null,"proposed_soat_expires_at"?: string | null,"ruat"?: string | null,"soat_expires_at"?: string | null,"updated_at"?: string,"year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vehicles_driver_id_fkey"
      columns: ["driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["profile_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_offer":
{ Args: { "p_offer_id": string }; Returns: string
                           },
"admin_close_ride":
{ Args: { "p_reason": string,"p_ride_id": string }; Returns: undefined
                           },
"admin_delete_account":
{ Args: { "p_reason": string,"p_user": string }; Returns: (string)[]
                           },
"admin_driver_qrs":
{ Args: Record<PropertyKey, never>; Returns: {
              "driver_id": string,"path": string,"updated_at": string
            }[]
                           },
"admin_find_account":
{ Args: { "p_query": string }; Returns: {
              "deleted": boolean,"email": string,"full_name": string,"id": string,"is_admin": boolean,"is_driver": boolean,"phone": string
            }[]
                           },
"admin_get_sos_contact":
{ Args: { "p_sos_id": string }; Returns: {
              "name": string,"phone": string
            }[]
                           },
"admin_get_sos_phones":
{ Args: { "p_sos_id": string }; Returns: {
              "is_reporter": boolean,"name": string,"phone": string,"role": string
            }[]
                           },
"admin_get_vehicle_docs":
{ Args: { "p_vehicle_id": string }; Returns: {
              "inspection_expires_at": string,"kind": Database["public"]['Enums']["vehicle_kind"],"owner_name": string,"ownership": Database["public"]['Enums']["vehicle_ownership"],"ruat": string,"soat_expires_at": string
            }[]
                           },
"admin_list_driver_applications":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_list_drivers":
{ Args: { "p_kind"?: Database["public"]['Enums']["vehicle_kind"] }; Returns: {
              "brand": string,"color": string,"completed_rides": number,"driver_id": string,"full_name": string,"inspection_expires_at": string,"kind": Database["public"]['Enums']["vehicle_kind"],"model": string,"owner_name": string,"ownership": Database["public"]['Enums']["vehicle_ownership"],"phone": string,"plate": string,"rating_avg": number,"soat_expires_at": string,"status": Database["public"]['Enums']["driver_status"],"union_member_number": string,"vehicle_id": string,"year": number
            }[]
                           },
"admin_list_rides":
{ Args: { "p_before"?: string,"p_before_id"?: string,"p_limit"?: number,"p_status"?: (Database["public"]['Enums']["ride_status"])[] }; Returns: {
              "created_at": string,"destination_text": string,"driver_name": string,"driver_union_number": string,"fare_zone": Database["public"]['Enums']["fare_zone"],"final_fare_cents": number,"id": string,"offered_fare_cents": number,"origin_text": string,"passenger_name": string,"service_kind": Database["public"]['Enums']["vehicle_kind"],"status": Database["public"]['Enums']["ride_status"]
            }[]
                           },
"admin_list_sos":
{ Args: { "p_only_open"?: boolean }; Returns: {
              "created_at": string,"destination_text": string,"driver_name": string,"handled_at": string,"id": string,"lat": number,"lng": number,"origin_text": string,"passenger_name": string,"reporter_name": string,"ride_id": string,"service_kind": Database["public"]['Enums']["vehicle_kind"]
            }[]
                           },
"admin_resolve_sos":
{ Args: { "p_sos_id": string }; Returns: undefined
                           },
"admin_review_driver":
{ Args: { "p_approve": boolean,"p_document_ids"?: (string)[],"p_driver_id": string,"p_reason"?: string,"p_seen_updated_at"?: string }; Returns: undefined
                           },
"admin_set_contact_phone":
{ Args: { "p_phone": string,"p_user_id": string }; Returns: undefined
                           },
"admin_set_driver_status":
{ Args: { "p_driver_id": string,"p_status": Database["public"]['Enums']["driver_status"] }; Returns: undefined
                           },
"admin_set_vehicle_docs":
{ Args: { "p_inspection_expires_at": string,"p_soat_expires_at": string,"p_vehicle_id": string }; Returns: undefined
                           },
"cancel_ride":
{ Args: { "p_reason"?: string,"p_ride_id": string }; Returns: undefined
                           },
"clear_my_qr":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"clear_my_trusted_contact":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"complete_ride":
{ Args: { "p_ride_id": string }; Returns: undefined
                           },
"confirm_payment":
{ Args: { "p_method": string,"p_ride_id": string }; Returns: undefined
                           },
"consume_geo_quota":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"consume_geo_upstream_credit":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"create_ride":
{ Args: { "p_comment"?: string,"p_dest_lat": number,"p_dest_lng": number,"p_dest_text": string,"p_offered_fare_cents": number,"p_origin_lat": number,"p_origin_lng": number,"p_origin_text": string,"p_passenger_count"?: number,"p_service_kind"?: Database["public"]['Enums']["vehicle_kind"] }; Returns: string
                           },
"create_trip_share":
{ Args: { "p_ride_id": string }; Returns: string
                           },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"driver_arrived":
{ Args: { "p_ride_id": string }; Returns: undefined
                           },
"expire_stale":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_my_driver_application":
{ Args: Record<PropertyKey, never>; Returns: {
              "approved_at": string,"ci_number": string,"documents": Json,"license_number": string,"rejected_reason": string,"status": Database["public"]['Enums']["driver_status"],"union_member_number": string,"updated_at": string,"vehicle": Json
            }[]
                           },
"get_my_phone":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"get_my_qr":
{ Args: Record<PropertyKey, never>; Returns: {
              "path": string,"updated_at": string
            }[]
                           },
"get_my_ride_pin":
{ Args: { "p_ride_id": string }; Returns: string
                           },
"get_my_trusted_contact":
{ Args: Record<PropertyKey, never>; Returns: {
              "name": string,"phone": string
            }[]
                           },
"get_nearby_requests":
{ Args: Record<PropertyKey, never>; Returns: Json[]
                           },
"get_ride_contact":
{ Args: { "p_ride_id": string }; Returns: {
              "full_name": string,"phone": string
            }[]
                           },
"get_ride_offers":
{ Args: { "p_ride_id": string }; Returns: Json[]
                           },
"get_ride_qr":
{ Args: { "p_ride_id": string }; Returns: string
                           },
"get_shared_trip":
{ Args: { "p_token": string }; Returns: Json
                           },
"make_offer":
{ Args: { "p_price_cents": number,"p_ride_id": string }; Returns: string
                           },
"push_claim":
{ Args: { "p_limit"?: number }; Returns: {
              "id": number,"kind": string,"payload": Json,"sent_tokens": (string)[],"tokens": (string)[]
            }[]
                           },
"push_done":
{ Args: { "p_ids": (number)[] }; Returns: undefined
                           },
"push_drop_token":
{ Args: { "p_token": string }; Returns: undefined
                           },
"push_mark_sent":
{ Args: { "p_id": number,"p_tokens": (string)[] }; Returns: undefined
                           },
"quote_fare":
{ Args: { "p_dest_lat": number,"p_dest_lng": number,"p_distance_m": number,"p_duration_s": number,"p_kind": Database["public"]['Enums']["vehicle_kind"],"p_origin_lat": number,"p_origin_lng": number }; Returns: {
              "fare_cents": number,"min_fare_cents": number,"zone": Database["public"]['Enums']["fare_zone"]
            }[]
                           },
"raise_ride_fare":
{ Args: { "p_fare_cents": number,"p_ride_id": string }; Returns: undefined
                           },
"rate_ride":
{ Args: { "p_comment"?: string,"p_ride_id": string,"p_stars": number }; Returns: undefined
                           },
"register_push_token":
{ Args: { "p_platform": string,"p_token": string }; Returns: undefined
                           },
"revoke_trip_shares":
{ Args: { "p_ride_id": string }; Returns: undefined
                           },
"send_ride_message":
{ Args: { "p_client_id": string,"p_code": string,"p_ride_id": string }; Returns: undefined
                           },
"set_my_phone":
{ Args: { "p_phone": string }; Returns: undefined
                           },
"set_my_qr":
{ Args: { "p_path": string }; Returns: string
                           },
"set_my_trusted_contact":
{ Args: { "p_name": string,"p_phone": string }; Returns: undefined
                           },
"start_ride":
{ Args: { "p_pin": string,"p_ride_id": string }; Returns: Json
                           },
"submit_driver_application":
{ Args: { "p": Json }; Returns: undefined
                           },
"suggest_fare":
{ Args: { "p_distance_m": number,"p_duration_s": number }; Returns: number
                           },
"trigger_sos":
{ Args: { "p_client_event_id": string,"p_lat": number,"p_lng": number,"p_ride_id"?: string }; Returns: string
                           },
"unregister_push_token":
{ Args: { "p_token": string }; Returns: undefined
                           },
"upsert_driver_location":
{ Args: { "p_heading"?: number,"p_is_online"?: boolean,"p_lat": number,"p_lng": number,"p_speed"?: number }; Returns: undefined
                           },
"withdraw_offer":
{ Args: { "p_offer_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "document_status": "pending"|"approved"|"rejected","document_type": "license"|"ci_front"|"ci_back"|"ruat"|"soat"|"vehicle_photo"|"selfie"|"inspection","driver_status": "pending"|"approved"|"suspended"|"rejected","fare_zone": "urban"|"intermunicipal"|"express","offer_status": "active"|"accepted"|"rejected"|"expired"|"withdrawn","ride_status": "requested"|"assigned"|"driver_arrived"|"in_progress"|"completed"|"cancelled_passenger"|"cancelled_driver"|"expired","vehicle_kind": "taxi"|"moto","vehicle_ownership": "owner"|"hired"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "document_status": ["pending", "approved", "rejected"],"document_type": ["license", "ci_front", "ci_back", "ruat", "soat", "vehicle_photo", "selfie", "inspection"],"driver_status": ["pending", "approved", "suspended", "rejected"],"fare_zone": ["urban", "intermunicipal", "express"],"offer_status": ["active", "accepted", "rejected", "expired", "withdrawn"],"ride_status": ["requested", "assigned", "driver_arrived", "in_progress", "completed", "cancelled_passenger", "cancelled_driver", "expired"],"vehicle_kind": ["taxi", "moto"],"vehicle_ownership": ["owner", "hired"]
          }
        }
} as const
