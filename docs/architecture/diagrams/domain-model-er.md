# ER diagram: domain model

The stored API tables, drawn from the SQLAlchemy models in [`models/`](../../../apps/api/src/lorenzo_api/models) and the table list in [`copyable_tables.py`](../../../apps/api/src/lorenzo_api/copyable_tables.py). Every stored table appears in exactly one group below, with its columns and its foreign keys; a table added to the models belongs here too. The diagrams are grouped to keep the entry/component core, stat vocabulary, computed stats, game systems and templates, features and grants, information, calendars, Events and Facts, Sessions and Scenes, Writing, Locations and Maps, Clocks, Relationships and Social Webs, accounts and repository machinery readable. A table referenced from another group appears there by name only; its columns are defined in its own group.

Columns show primary and foreign keys and nullable values. Routine `created_at`/`updated_at` and `created_by`/`updated_by` columns and their attribution edges are omitted, as are the `actor_id` and `author_id` attribution columns of history and note rows (`entity_stat_change`, the `manuscript_*` recovery tables, `writing_comment`); timestamps and attribution differ by table, so consult the model and [ADR 0029](../../adr/0029-attribution-created-by-updated-by.md) for their exact shape. Views (`v_item`, `v_item_instance`, `v_character`, `v_effective_stat`) are reads over these tables, not stored tables.

Relationship lines are foreign-key references: dotted lines do not claim a cascade or ownership rule. A same-tenant composite foreign key is drawn once by its non-tenant columns (`entity_id, stat_definition_id` for the formula tables); every tenant table still carries `tenant_id` and enforced RLS. Unique constraints, checks, trigger rules and delete actions are defined in the migrations and the [ADR index](../../adr/README.md), not reproduced here.

## Entries, inheritance, containment and ownership

```mermaid
erDiagram
    ENTITY ||..o{ BEING : "entity_id"
    BEING ||..o{ CHARACTER : "entity_id"
    PLAYER |o..o{ CHARACTER : "owner_player_id"
    ENTITY ||..o{ CONTAINMENT : "child_entity_id"
    ENTITY ||..o{ CONTAINMENT : "parent_entity_id"
    ENTITY ||..o{ ENTITY_PROTOTYPE : "entity_id"
    ENTITY ||..o{ ENTITY_PROTOTYPE : "prototype_id"
    ENTITY ||..o{ ENTITY_SLUG : "entity_id"
    ENTITY ||..o{ ENTITY_STAT_GROUP : "entity_id"
    STAT_GROUP ||..o{ ENTITY_STAT_GROUP : "stat_group_id"
    BEING ||..o{ GROUP_MEMBER : "character_entity_id"
    ENTITY ||..o{ GROUP_MEMBER : "group_entity_id"
    ENTITY ||..o{ ITEM : "entity_id"
    ENTITY ||..o{ ITEM_INSTANCE : "entity_id"
    ENTITY ||..o{ OWNERSHIP : "owned_entity_id"
    ENTITY ||..o{ OWNERSHIP : "owner_character_id"
    BEING {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    CHARACTER {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid owner_player_id FK "nullable"
    }
    CONTAINMENT {
        uuid child_entity_id PK,FK
        uuid parent_entity_id FK
        uuid tenant_id FK
        int quantity
    }
    ENTITY {
        uuid id PK
        uuid tenant_id FK
        string name
    }
    ENTITY_PROTOTYPE {
        uuid entity_id PK,FK
        uuid prototype_id PK,FK
        uuid tenant_id FK
        int position
    }
    ENTITY_SLUG {
        uuid entity_id PK,FK
        uuid tenant_id FK
        string slug
    }
    ENTITY_STAT_GROUP {
        uuid entity_id PK,FK
        uuid stat_group_id PK,FK
        uuid tenant_id FK
    }
    GROUP_MEMBER {
        uuid group_entity_id PK,FK
        uuid character_entity_id PK,FK
        uuid tenant_id FK
    }
    ITEM {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean in_public_catalog
        boolean starts_inactive
    }
    ITEM_INSTANCE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean active
    }
    OWNERSHIP {
        uuid owned_entity_id PK,FK
        uuid owner_character_id FK
        uuid tenant_id FK
    }
```

## Stat vocabulary and values

```mermaid
erDiagram
    ENTITY ||..o{ ENTITY_STAT : "entity_id"
    STAT_DEFINITION ||..o{ ENTITY_STAT : "stat_definition_id"
    ENTITY ||..o{ ENTITY_STAT_CHANGE : "entity_id"
    STAT_DEFINITION ||..o{ ENTITY_STAT_CHANGE : "stat_definition_id"
    STAT_DEFINITION |o..o{ STAT_DEFINITION : "max_hint_id"
    STAT_DEFINITION |o..o{ STAT_DEFINITION : "min_hint_id"
    STAT_DEFINITION |o..o{ STAT_DEFINITION : "resolved_hint_id"
    STAT_GROUP ||..o{ STAT_DEFINITION : "stat_group_id"
    STAT_DEFINITION ||..o{ STAT_DEFINITION_ENUM_VALUE : "stat_definition_id"
    ENTITY_STAT {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        int value_int "nullable"
        string value_text "nullable"
        float value_float "nullable"
        boolean value_bool "nullable"
        int dice_count "nullable"
        int dice_sides "nullable"
        string dice_drop_mode "nullable"
        int dice_drop_count "nullable"
    }
    ENTITY_STAT_CHANGE {
        uuid id PK
        uuid tenant_id FK
        uuid entity_id FK
        uuid stat_definition_id FK
        json old_value "nullable"
        json new_value "nullable"
    }
    STAT_DEFINITION {
        uuid id PK
        uuid tenant_id FK
        uuid stat_group_id FK
        string name
        string role "nullable"
        string value_type
        string unit "nullable"
        boolean adjustable_in_play
        boolean pin
        boolean signed
        int position
        uuid max_hint_id FK "nullable"
        uuid min_hint_id FK "nullable"
        uuid resolved_hint_id FK "nullable"
        float min_value "nullable"
        float max_value "nullable"
    }
    STAT_DEFINITION_ENUM_VALUE {
        uuid id PK
        uuid tenant_id FK
        uuid stat_definition_id FK
        string value
        int sort_order
    }
    STAT_GROUP {
        uuid id PK
        uuid tenant_id FK
        string name
        string role "nullable"
        int priority
        uuid system_id FK "nullable"
        boolean mandatory
        int position
    }
```

## Computed stats

A computed stat is one `computed_stat` row per entry and stat definition plus one row in the table of its formula. Each formula table is keyed by the same two columns, drawn once as `entity_id, stat_definition_id`.

```mermaid
erDiagram
    ENTITY ||..o{ COMPUTED_STAT : "entity_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT : "stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_COMPARISON : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_COMPARISON : "left_stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_COMPARISON : "right_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_CONTENTS : "entity_id, stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_CONTENTS : "source_stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_CONTENTS : "where_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_DICE : "entity_id, stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_DICE : "count_stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_DICE : "sides_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_DICE_VALUE : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_DICE_VALUE : "source_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_EXTREMUM : "entity_id, stat_definition_id"
    COMPUTED_STAT_EXTREMUM ||..o{ COMPUTED_STAT_EXTREMUM_INPUT : "entity_id, stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_EXTREMUM_INPUT : "source_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_LINEAR : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_LINEAR : "source_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_PRODUCT : "entity_id, stat_definition_id"
    COMPUTED_STAT_PRODUCT ||..o{ COMPUTED_STAT_PRODUCT_FACTOR : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_PRODUCT_FACTOR : "source_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_RATIO : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_RATIO : "numerator_stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_RATIO : "denominator_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_SELECT : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_SELECT : "source_stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_SELECT : "otherwise_stat_definition_id"
    COMPUTED_STAT_SELECT ||..o{ COMPUTED_STAT_SELECT_STEP : "entity_id, stat_definition_id"
    STAT_DEFINITION |o..o{ COMPUTED_STAT_SELECT_STEP : "result_stat_definition_id"
    COMPUTED_STAT ||..o| COMPUTED_STAT_SUM : "entity_id, stat_definition_id"
    COMPUTED_STAT_SUM ||..o{ COMPUTED_STAT_SUM_TERM : "entity_id, stat_definition_id"
    STAT_DEFINITION ||..o{ COMPUTED_STAT_SUM_TERM : "source_stat_definition_id"
    COMPUTED_STAT {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
    }
    COMPUTED_STAT_COMPARISON {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid left_stat_definition_id FK
        string comparator
        uuid right_stat_definition_id FK "nullable"
        string right_constant "nullable"
        string true_value "nullable"
        string false_value "nullable"
    }
    COMPUTED_STAT_CONTENTS {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid source_stat_definition_id FK "nullable"
        string aggregate
        boolean only_active
        string only_kind "nullable"
        uuid where_stat_definition_id FK "nullable"
        string if_none "nullable"
    }
    COMPUTED_STAT_DICE {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid count_stat_definition_id FK "nullable"
        int count_constant "nullable"
        uuid sides_stat_definition_id FK "nullable"
        int sides_constant "nullable"
    }
    COMPUTED_STAT_DICE_VALUE {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid source_stat_definition_id FK
        string read_as
        string round_mode
    }
    COMPUTED_STAT_EXTREMUM {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        string pick
        string round_mode
    }
    COMPUTED_STAT_EXTREMUM_INPUT {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        int position PK
        uuid tenant_id FK
        uuid source_stat_definition_id FK "nullable"
        string constant "nullable"
    }
    COMPUTED_STAT_LINEAR {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid source_stat_definition_id FK
        string multiplier
        string offset
        string round_mode
    }
    COMPUTED_STAT_PRODUCT {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        string multiplier
        string offset
        string round_mode
    }
    COMPUTED_STAT_PRODUCT_FACTOR {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        int position PK
        uuid tenant_id FK
        uuid source_stat_definition_id FK
    }
    COMPUTED_STAT_RATIO {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid numerator_stat_definition_id FK
        uuid denominator_stat_definition_id FK "nullable"
        string denominator_constant "nullable"
        string multiplier
        string offset
        string round_mode
    }
    COMPUTED_STAT_SELECT {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        uuid source_stat_definition_id FK
        string mode
        string otherwise_number "nullable"
        string otherwise_text "nullable"
        boolean otherwise_bool "nullable"
        uuid otherwise_stat_definition_id FK "nullable"
    }
    COMPUTED_STAT_SELECT_STEP {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        int position PK
        uuid tenant_id FK
        string threshold "nullable"
        string match_value "nullable"
        string result_number "nullable"
        string result_text "nullable"
        boolean result_bool "nullable"
        uuid result_stat_definition_id FK "nullable"
    }
    COMPUTED_STAT_SUM {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
        string offset
        string round_mode
    }
    COMPUTED_STAT_SUM_TERM {
        uuid entity_id PK,FK
        uuid stat_definition_id PK,FK
        uuid source_stat_definition_id PK,FK
        uuid tenant_id FK
        string coefficient
        int position
    }
```

## Game systems and templates

```mermaid
erDiagram
    SYSTEM |o..o{ CAMPAIGN : "system_id"
    ENTITY |o..o{ SYSTEM : "root_entry_id"
    SYSTEM |o..o{ STAT_GROUP : "system_id"
    SYSTEM |o..o{ TEMPLATE : "system_id"
    ENTITY |o..o{ TEMPLATE : "required_ancestor_entry_id"
    TEMPLATE ||..o{ TEMPLATE_SLOT : "template_id"
    STAT_GROUP |o..o{ TEMPLATE_SLOT : "stat_group_id"
    TEMPLATE_SLOT ||..o{ TEMPLATE_SLOT_EXCLUSION : "slot_id"
    STAT_DEFINITION ||..o{ TEMPLATE_SLOT_EXCLUSION : "stat_definition_id"
    TEMPLATE_SLOT ||..o{ TEMPLATE_SLOT_STAT : "slot_id"
    STAT_DEFINITION ||..o{ TEMPLATE_SLOT_STAT : "stat_definition_id"
    SYSTEM {
        uuid id PK
        uuid tenant_id FK
        string slug
        string name
        uuid root_entry_id FK "nullable"
    }
    TEMPLATE {
        uuid id PK
        uuid tenant_id FK
        string name
        uuid system_id FK "nullable"
        string required_kind "nullable"
        uuid required_ancestor_entry_id FK "nullable"
    }
    TEMPLATE_SLOT {
        uuid id PK
        uuid tenant_id FK
        uuid template_id FK
        int position
        string kind
        string label "nullable"
        uuid stat_group_id FK "nullable"
        string information_type "nullable"
        string held_order "nullable"
    }
    TEMPLATE_SLOT_EXCLUSION {
        uuid slot_id PK,FK
        uuid stat_definition_id PK,FK
        uuid tenant_id FK
    }
    TEMPLATE_SLOT_STAT {
        uuid slot_id PK,FK
        int position PK
        uuid tenant_id FK
        uuid stat_definition_id FK
        string label "nullable"
    }
```

## Features and grants

```mermaid
erDiagram
    ENTITY ||..o{ FEATURE : "entity_id"
    ENTITY ||..o{ FEATURE_INSTANCE : "entity_id"
    FEATURE ||..o{ FEATURE_PREREQUISITE : "feature_id"
    STAT_DEFINITION ||..o{ FEATURE_PREREQUISITE : "stat_definition_id"
    STAT_DEFINITION |o..o{ FEATURE_PREREQUISITE : "right_stat_definition_id"
    ENTITY ||..o{ GRANT_RULE : "entry_id"
    ENTITY |o..o{ GRANT_RULE : "option_category_entry_id"
    STAT_DEFINITION |o..o{ GRANT_RULE : "count_stat_definition_id"
    GRANT_RULE ||..o{ GRANT_RULE_CONDITION : "rule_id"
    STAT_DEFINITION ||..o{ GRANT_RULE_CONDITION : "stat_definition_id"
    STAT_DEFINITION |o..o{ GRANT_RULE_CONDITION : "right_stat_definition_id"
    GRANT_RULE ||..o{ GRANT_RULE_OPTION : "rule_id"
    ENTITY ||..o{ GRANT_RULE_OPTION : "option_entry_id"
    ENTITY ||..o{ GRANT_RECORD : "holder_id"
    ENTITY ||..o{ GRANT_RECORD : "feature_id"
    ENTITY |o..o{ GRANT_RECORD : "source_ref_id"
    GRANT_RULE |o..o{ GRANT_RECORD : "rule_id"
    FEATURE_INSTANCE |o..o{ GRANT_RECORD : "feature_instance_id"
    FEATURE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean repeatable
        boolean starts_inactive
    }
    FEATURE_INSTANCE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean active
    }
    FEATURE_PREREQUISITE {
        uuid id PK
        uuid tenant_id FK
        uuid feature_id FK
        int position
        uuid stat_definition_id FK
        string comparator
        string right_constant "nullable"
        uuid right_stat_definition_id FK "nullable"
    }
    GRANT_RECORD {
        uuid id PK
        uuid tenant_id FK
        uuid holder_id FK
        uuid rule_id FK "nullable"
        uuid source_ref_id FK "nullable"
        uuid feature_id FK
        uuid feature_instance_id FK "nullable"
        string state
        string revoked_reason "nullable"
    }
    GRANT_RULE {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        string label "nullable"
        int position
        string mode
        int min_count
        int max_count "nullable"
        uuid count_stat_definition_id FK "nullable"
        uuid option_category_entry_id FK "nullable"
        string lasts
        boolean changeable
    }
    GRANT_RULE_CONDITION {
        uuid id PK
        uuid tenant_id FK
        uuid rule_id FK
        int position
        string subject
        uuid stat_definition_id FK
        string comparator
        string right_constant "nullable"
        uuid right_stat_definition_id FK "nullable"
    }
    GRANT_RULE_OPTION {
        uuid rule_id PK,FK
        uuid option_entry_id PK,FK
        uuid tenant_id FK
        int position
    }
```

## Information and payloads

```mermaid
erDiagram
    PAYLOAD ||..o{ CONTENT_REFERENCE : "payload_id"
    ENTITY ||..o{ INFORMATION : "entity_id"
    INFORMATION ||..o{ KNOWLEDGE : "information_id"
    ENTITY |o..o{ KNOWLEDGE : "knower_entity_id"
    PLAYER |o..o{ KNOWLEDGE : "knower_player_id"
    INFORMATION ||..o{ INFORMATION_VERDICT : "claim_information_id"
    INFORMATION ||..o{ INFORMATION_VERDICT : "evidence_information_id"
    INFORMATION_VERDICT |o..o| INFORMATION_VERDICT : "supersedes_verdict_id"
    INFORMATION ||..o{ INFORMATION_DERIVATION : "from_information_id"
    INFORMATION ||..o{ INFORMATION_DERIVATION : "to_information_id"
    INFORMATION ||..o{ PAYLOAD : "information_id"
    PAYLOAD ||..o{ PAYLOAD_DESCRIPTION : "payload_id"
    PAYLOAD ||..o{ PAYLOAD_DOCUMENT : "payload_id"
    PAYLOAD ||..o{ PAYLOAD_NUMBER : "payload_id"
    PAYLOAD ||..o{ PAYLOAD_PICTURE : "payload_id"
    CONTENT_REFERENCE {
        uuid payload_id PK,FK
        int position PK
        uuid tenant_id FK
        string kind
        string hint
        string target
    }
    INFORMATION {
        uuid id PK
        uuid tenant_id FK
        uuid entity_id FK
        string title
        string type
        boolean is_public
        boolean shared_with_participants
        int order
        string epistemic_kind
    }
    INFORMATION_TYPE {
        string name PK
        boolean is_singleton
        string category
    }
    KNOWLEDGE {
        uuid id PK
        uuid tenant_id FK
        uuid knower_entity_id FK "nullable"
        uuid knower_player_id FK "nullable"
        uuid information_id FK
        int confidence "nullable, 0 to 100"
    }
    INFORMATION_VERDICT {
        uuid id PK
        uuid tenant_id FK
        uuid claim_information_id FK
        uuid evidence_information_id FK
        string verdict "confirms, refutes, partial or moot"
        uuid supersedes_verdict_id FK "nullable, same claim"
        uuid created_by FK "nullable"
        timestamptz created_at
    }
    INFORMATION_DERIVATION {
        uuid id PK
        uuid tenant_id FK
        uuid from_information_id FK "the retelling"
        uuid to_information_id FK "its source"
        uuid created_by FK "nullable"
        timestamptz created_at
    }
    PAYLOAD {
        uuid id PK
        uuid tenant_id FK
        uuid information_id FK
        int order
    }
    PAYLOAD_DESCRIPTION {
        uuid payload_id PK,FK
        uuid tenant_id FK
        string locale
        string content
    }
    PAYLOAD_DOCUMENT {
        uuid payload_id PK,FK
        uuid tenant_id FK
        bytes data
        string filename
        string file_type
    }
    PAYLOAD_NUMBER {
        uuid payload_id PK,FK
        uuid tenant_id FK
        string value
    }
    PAYLOAD_PICTURE {
        uuid payload_id PK,FK
        uuid tenant_id FK
        bytes data
        string file_type
        bytes sha256
    }
```

## People, campaigns, credentials and activity

```mermaid
erDiagram
    APP_USER |o..o{ APP_USER : "suspended_by"
    APP_USER |o..o{ AUDIT_LOG : "actor_id"
    ENTITY ||..o{ CAMPAIGN : "entity_id"
    CAMPAIGN ||..o{ CAMPAIGN_GM : "campaign_id"
    APP_USER ||..o{ CAMPAIGN_GM : "user_id"
    CAMPAIGN ||..o{ CAMPAIGN_PROFILE_PICTURE : "campaign_id"
    PROFILE_PICTURE ||..o{ CAMPAIGN_PROFILE_PICTURE : "profile_picture_id"
    CHARACTER ||..o{ CHARACTER_PLAYER : "character_entity_id"
    PLAYER ||..o{ CHARACTER_PLAYER : "player_id"
    APP_USER |o..o{ DEVICE_AUTHORIZATION : "user_id"
    APP_USER |o..o{ ENTITY_CHANGE : "actor_user_id"
    APP_USER ||..o{ ENTITY_CHANGE : "user_id"
    CAMPAIGN |o..o{ INVITE : "campaign_id"
    APP_USER ||..o{ MEMBERSHIP : "user_id"
    APP_USER ||..o{ NOTIFICATION : "user_id"
    APP_USER ||..o{ PERSONAL_ACCESS_TOKEN : "user_id"
    CAMPAIGN ||..o{ PLAYER : "campaign_id"
    APP_USER ||..o{ PLAYER : "user_id"
    APP_USER ||..o{ SAVED_VIEW : "user_id"
    REPOSITORY_RELEASE |o..o{ TENANT : "current_release_id"
    STAT_GROUP |o..o{ TENANT : "being_stat_group_id"
    STAT_GROUP |o..o{ TENANT : "weapon_stat_group_id"
    STAT_DEFINITION |o..o{ TENANT : "relationship_directed_stat_id"
    STAT_DEFINITION |o..o{ TENANT : "relationship_reads_as_stat_id"
    STAT_DEFINITION |o..o{ TENANT : "relationship_reads_as_back_stat_id"
    STAT_DEFINITION |o..o{ TENANT : "relationship_membership_stat_id"
    APP_USER |o..o{ TENANT : "delisted_by"
    CAMPAIGN ||..o{ TENANT_ADMIN_CAMPAIGN_OPT_OUT : "campaign_id"
    APP_USER ||..o{ TENANT_ADMIN_CAMPAIGN_OPT_OUT : "user_id"
    PROFILE_PICTURE ||..o{ TENANT_PROFILE_PICTURE : "profile_picture_id"
    PROFILE_PICTURE ||..o{ USER_PROFILE_PICTURE : "profile_picture_id"
    APP_USER ||..o{ USER_PROFILE_PICTURE : "user_id"
    APP_USER {
        uuid id PK
        string authgear_subject_id
        string email "nullable"
        string nickname "nullable"
        datetime suspended_at "nullable"
        uuid suspended_by FK "nullable"
        string suspension_reason "nullable"
        string display_name "nullable"
        string pronouns "nullable"
        string bio "nullable"
        array locales
        string user_color "nullable"
        array last_seen_roles
        datetime gravatar_checked_at "nullable"
    }
    AUDIT_LOG {
        uuid id PK
        uuid tenant_id FK
        uuid actor_id FK "nullable"
        string action
        string target_type
        uuid target_id "nullable"
        string detail "nullable"
    }
    CAMPAIGN {
        uuid id PK
        uuid tenant_id FK
        string name
        string game_system
        string slug
        string description
        boolean secret
        boolean player_self_service
        string gm_title "nullable"
        string gm_title_plural "nullable"
        uuid entity_id FK
        uuid system_id FK "nullable"
    }
    CAMPAIGN_GM {
        uuid tenant_id PK,FK
        uuid user_id PK,FK
        uuid campaign_id PK,FK
    }
    CAMPAIGN_PROFILE_PICTURE {
        uuid campaign_id PK,FK
        uuid tenant_id FK
        uuid profile_picture_id FK
    }
    CHARACTER_PLAYER {
        uuid character_entity_id PK,FK
        uuid player_id PK,FK
        uuid tenant_id FK
    }
    DEVICE_AUTHORIZATION {
        uuid id PK
        string device_code_hash
        string user_code
        string client_name "nullable"
        string status
        uuid user_id FK "nullable"
        string token_name "nullable"
        datetime token_expires_at "nullable"
        datetime expires_at
        datetime last_polled_at "nullable"
    }
    ENTITY_CHANGE {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        uuid character_entity_id
        uuid entity_id
        string kind
        string entity_name
        string detail "nullable"
        uuid actor_user_id FK "nullable"
        boolean actor_visible
        datetime occurred_at
    }
    INVITE {
        uuid id PK
        uuid tenant_id FK
        string kind
        uuid campaign_id FK "nullable"
        string token_hash
        string role "nullable"
        datetime expires_at
        int max_uses "nullable"
        int use_count
        datetime revoked_at "nullable"
    }
    MEMBERSHIP {
        uuid tenant_id PK,FK
        uuid user_id PK,FK
        string role
    }
    NOTIFICATION {
        uuid id PK
        uuid batch_id
        uuid user_id FK
        uuid tenant_id FK "nullable"
        string scope
        uuid source_id "nullable"
        string type
        string title
        string body
        datetime read_at "nullable"
    }
    PERSONAL_ACCESS_TOKEN {
        uuid id PK
        uuid user_id FK
        string name
        string token_hash
        string token_hint
        datetime last_used_at "nullable"
        datetime expires_at "nullable"
        datetime revoked_at "nullable"
    }
    PLAYER {
        uuid id PK
        uuid user_id FK
        uuid campaign_id FK
        uuid tenant_id FK
        boolean self_service "nullable"
    }
    PROFILE_PICTURE {
        uuid id PK
        bytes data
        string file_type
    }
    SAVED_VIEW {
        uuid id PK
        uuid tenant_id FK
        uuid user_id FK
        string app
        string list
        string name
        json query
    }
    TENANT {
        uuid id PK
        string name
        string slug
        string description
        string kind
        datetime published_at "nullable"
        datetime delisted_at "nullable"
        uuid delisted_by FK "nullable"
        string delist_reason "nullable"
        datetime deprecated_at "nullable"
        string deprecated_message "nullable"
        array released_over
        boolean released_public
        boolean hides_entries
        uuid current_release_id FK "nullable"
        boolean npcs_shared_with_gms
        boolean controllers_award_features
        int export_revision
        uuid being_stat_group_id FK "nullable"
        uuid weapon_stat_group_id FK "nullable"
        string ability_information_type "nullable"
        uuid relationship_directed_stat_id FK "nullable"
        uuid relationship_reads_as_stat_id FK "nullable"
        uuid relationship_reads_as_back_stat_id FK "nullable"
        uuid relationship_membership_stat_id FK "nullable"
    }
    TENANT_ADMIN_CAMPAIGN_OPT_OUT {
        uuid tenant_id PK,FK
        uuid user_id PK,FK
        uuid campaign_id PK,FK
    }
    TENANT_PROFILE_PICTURE {
        uuid tenant_id PK,FK
        uuid profile_picture_id FK
    }
    USER_PROFILE_PICTURE {
        uuid user_id PK,FK
        uuid profile_picture_id FK
    }
```

## Repositories, copies, profiles and releases

```mermaid
erDiagram
    APP_USER |o..o{ REPOSITORY_COPY : "copied_by"
    ENTITY |o..o{ REPOSITORY_COPY_LINK_ENTITY : "entity_id"
    STAT_DEFINITION |o..o{ REPOSITORY_COPY_LINK_STAT_DEFINITION : "stat_definition_id"
    STAT_GROUP |o..o{ REPOSITORY_COPY_LINK_STAT_GROUP : "stat_group_id"
    SYSTEM |o..o{ REPOSITORY_COPY_LINK_SYSTEM : "system_id"
    TEMPLATE |o..o{ REPOSITORY_COPY_LINK_TEMPLATE : "template_id"
    PROFILE_PICTURE |o..o{ REPOSITORY_PROFILE : "cover_picture_id"
    REPOSITORY_RELEASE |o..o{ RELEASE_FANOUT : "release_id"
    REPOSITORY_RELEASE ||..o{ REPOSITORY_RELEASE_DOCUMENT : "release_id"
    ENTITY ||..o{ REPOSITORY_SHOWCASE : "entity_id"
    TENANT ||..o{ REPOSITORY_SUBSCRIPTION : "repository_tenant_id"
    TENANT ||..o{ REPOSITORY_SUBSCRIPTION : "subscriber_tenant_id"
    REPOSITORY_COPY {
        uuid tenant_id PK,FK
        uuid repository_tenant_id PK
        string repository_name
        datetime copied_at
        uuid copied_by FK "nullable"
        datetime synced_at
        uuid synced_release_id "nullable"
        string inclusion
        json carries
    }
    REPOSITORY_COPY_LINK_ATTACHMENT {
        uuid tenant_id PK,FK
        uuid source_tenant_id PK
        uuid child_source_id PK
        uuid parent_source_id PK
        datetime copied_at
    }
    REPOSITORY_COPY_LINK_ENTITY {
        uuid tenant_id PK,FK
        uuid source_id PK
        uuid source_tenant_id
        uuid entity_id FK "nullable"
        json snapshot
        json manuscript_baseline "nullable"
        boolean hidden
        datetime copied_at
    }
    REPOSITORY_COPY_LINK_STAT_DEFINITION {
        uuid tenant_id PK,FK
        uuid source_id PK
        uuid source_tenant_id
        uuid stat_definition_id FK "nullable"
        string mode
        json snapshot
        datetime copied_at
    }
    REPOSITORY_COPY_LINK_STAT_GROUP {
        uuid tenant_id PK,FK
        uuid source_id PK
        uuid source_tenant_id
        uuid stat_group_id FK "nullable"
        string mode
        json snapshot
        datetime copied_at
    }
    REPOSITORY_COPY_LINK_SYSTEM {
        uuid tenant_id PK,FK
        uuid source_id PK
        uuid source_tenant_id
        uuid system_id FK "nullable"
        string mode
        json snapshot
        datetime copied_at
    }
    REPOSITORY_COPY_LINK_TEMPLATE {
        uuid tenant_id PK,FK
        uuid source_id PK
        uuid source_tenant_id
        uuid template_id FK "nullable"
        json snapshot
        datetime copied_at
    }
    REPOSITORY_PROFILE {
        uuid tenant_id PK,FK
        string visibility
        string preview
        boolean listed
        string summary
        string licence_label "nullable"
        string licence_url "nullable"
        json credits
        array tags
        string system "nullable"
        array systems
        array languages
        uuid cover_picture_id FK "nullable"
        string release_label "nullable"
        datetime released_at "nullable"
        int entry_count "nullable"
        int stat_definition_count "nullable"
        boolean may_be_included "nullable"
        boolean may_be_shown "nullable"
        boolean may_be_hidden "nullable"
        json release_sources "nullable"
    }
    REPOSITORY_RELEASE {
        uuid id PK
        uuid tenant_id FK
        int number
        string label
        string notes "nullable"
        boolean breaking
        string digest "nullable"
        json counts "nullable"
        json breaking_rows
        json warning_rows
    }
    RELEASE_FANOUT {
        uuid id PK
        uuid tenant_id FK
        uuid release_id FK "nullable"
        string type
        string title
        string body
        array recipients
        int cursor
        datetime done_at "nullable"
    }
    REPOSITORY_RELEASE_BLOB {
        uuid tenant_id PK,FK
        string sha256 PK
        bytes data
    }
    REPOSITORY_RELEASE_DOCUMENT {
        uuid release_id PK,FK
        uuid tenant_id FK
        int format
        bytes content
        array blobs
    }
    REPOSITORY_RELEASED_ROW {
        uuid id PK
        uuid tenant_id FK
        string kind
        uuid row_id
        uuid parent_id "nullable"
        string hash
        string name
        json facts
    }
    REPOSITORY_SHOWCASE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        int position
    }
    REPOSITORY_SUBSCRIPTION {
        uuid repository_tenant_id PK,FK
        uuid subscriber_tenant_id PK,FK
        string source
    }
```

## Calendars and dates

```mermaid
erDiagram
    ENTITY ||..o{ CALENDAR : "entity_id"
    CALENDAR ||..o{ CALENDAR_IMPORT : "calendar_entity_id"
    ENTITY ||..o{ CALENDAR_OBSERVANCE : "entity_id"
    CALENDAR ||..o{ CALENDAR_OBSERVANCE : "calendar_entity_id"
    ENTITY ||..o{ CALENDAR_PERIOD : "entity_id"
    CALENDAR ||..o{ CALENDAR_PERIOD : "calendar_entity_id"
    CALENDAR_PERIOD |o..o{ CALENDAR_PERIOD : "parent_entity_id"
    ENTITY ||..o{ ENTRY_CALENDAR_PERIOD : "entity_id"
    CALENDAR_PERIOD ||..o{ ENTRY_CALENDAR_PERIOD : "period_entity_id"
    CALENDAR {
        uuid entity_id PK,FK
        uuid tenant_id FK
        json definition
    }
    CALENDAR_IMPORT {
        uuid tenant_id PK,FK
        string source_key PK
        uuid calendar_entity_id FK
        json document
        json bindings
        string last_token "nullable"
        string last_request_hash "nullable"
        json receipt
    }
    CALENDAR_OBSERVANCE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid calendar_entity_id FK
        json rule
    }
    CALENDAR_PERIOD {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid calendar_entity_id FK
        int year
        string segment "nullable"
        int day "nullable"
        uuid parent_entity_id FK "nullable"
    }
    ENTRY_CALENDAR_PERIOD {
        uuid entity_id PK,FK
        uuid period_entity_id PK,FK
        uuid tenant_id FK
    }
```

## Events, Facts and audiences

```mermaid
erDiagram
    ENTITY ||..o{ ENTITY_AUDIENCE : "entity_id"
    ENTITY_AUDIENCE ||..o{ ENTITY_KNOWLEDGE : "entity_id"
    ENTITY |o..o{ ENTITY_KNOWLEDGE : "knower_entity_id"
    PLAYER |o..o{ ENTITY_KNOWLEDGE : "knower_player_id"
    ENTITY ||..o{ EVENT_GROUP_CREATION : "group_entity_id"
    EVENT_PARTICIPANT ||..o{ EVENT_LEARNING : "event_entity_id, being_entity_id"
    INFORMATION ||..o{ EVENT_LEARNING : "information_id"
    STORY_EVENT ||..o{ EVENT_PARTICIPANT : "event_entity_id"
    BEING ||..o{ EVENT_PARTICIPANT : "being_entity_id"
    STORY_EVENT ||..o{ EVENT_RELATIONSHIP : "from_event_id"
    STORY_EVENT ||..o{ EVENT_RELATIONSHIP : "to_event_id"
    ENTITY ||..o{ FACT : "entity_id"
    FACT ||..o{ FACT_ABOUT : "fact_entity_id"
    ENTITY ||..o{ FACT_ABOUT : "subject_entity_id"
    EVENT_PARTICIPANT ||..o{ LIVED_BEFORE : "from_event_id, being_entity_id"
    EVENT_PARTICIPANT ||..o{ LIVED_BEFORE : "to_event_id, being_entity_id"
    ENTITY ||..o{ STORY_EVENT : "entity_id"
    ENTITY_AUDIENCE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean is_public
        boolean shared_with_participants
    }
    ENTITY_KNOWLEDGE {
        uuid id PK
        uuid tenant_id FK
        uuid entity_id FK
        uuid knower_entity_id FK "nullable"
        uuid knower_player_id FK "nullable"
    }
    EVENT_GROUP_CREATION {
        uuid group_entity_id PK,FK
        uuid tenant_id FK
        string request_hash
    }
    EVENT_LEARNING {
        uuid event_entity_id PK,FK
        uuid being_entity_id PK,FK
        uuid information_id PK,FK
        uuid tenant_id FK
    }
    EVENT_PARTICIPANT {
        uuid event_entity_id PK,FK
        uuid being_entity_id PK,FK
        uuid tenant_id FK
    }
    EVENT_RELATIONSHIP {
        uuid from_event_id PK,FK
        uuid to_event_id PK,FK
        string kind PK
        uuid tenant_id FK
        boolean is_shared
    }
    FACT {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    FACT_ABOUT {
        uuid fact_entity_id PK,FK
        uuid subject_entity_id PK,FK
        uuid tenant_id FK
    }
    LIVED_BEFORE {
        uuid being_entity_id PK,FK
        uuid from_event_id PK,FK
        uuid to_event_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    STORY_EVENT {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
```

## Sessions and Scenes

```mermaid
erDiagram
    CALENDAR_PERIOD |o..o{ SCENE : "period_entity_id"
    ENTITY ||..o{ SCENE : "entity_id"
    ENTITY ||..o{ SCENE_APPEARANCE : "entity_id"
    SCENE ||..o{ SCENE_APPEARANCE : "scene_entity_id"
    STORY_SESSION ||..o{ SCENE_APPEARANCE : "session_entity_id"
    SCENE ||..o{ SCENE_BEING : "scene_entity_id"
    BEING ||..o{ SCENE_BEING : "being_entity_id"
    SCENE ||..o{ SCENE_EVENT : "scene_entity_id"
    STORY_EVENT ||..o{ SCENE_EVENT : "event_entity_id"
    SCENE ||..o{ SCENE_FACT : "scene_entity_id"
    FACT ||..o{ SCENE_FACT : "fact_entity_id"
    SCENE_APPEARANCE ||..o{ EVENT_PRESENTATION : "appearance_entity_id"
    STORY_EVENT ||..o{ EVENT_PRESENTATION : "event_entity_id"
    SESSION_PLAYER ||..o{ SESSION_CHARACTER : "session_entity_id, player_id"
    CHARACTER_PLAYER ||..o{ SESSION_CHARACTER : "character_entity_id, player_id"
    STORY_SESSION ||..o{ SESSION_EVENT : "session_entity_id"
    STORY_EVENT ||..o{ SESSION_EVENT : "event_entity_id"
    STORY_SESSION ||..o{ SESSION_FACT : "session_entity_id"
    FACT ||..o{ SESSION_FACT : "fact_entity_id"
    STORY_SESSION ||..o{ SESSION_GM : "session_entity_id"
    APP_USER ||..o{ SESSION_GM : "user_id"
    STORY_SESSION ||..o{ SESSION_PLAYER : "session_entity_id, campaign_id"
    PLAYER ||..o{ SESSION_PLAYER : "player_id, campaign_id"
    STORY_SESSION ||..o{ SESSION_SEQUENCE : "session_entity_id, campaign_id"
    ENTITY ||..o{ STORY_SESSION : "entity_id"
    CAMPAIGN ||..o{ STORY_SESSION : "campaign_id"
    CALENDAR_PERIOD |o..o{ STORY_SESSION : "start_period_id"
    EVENT_PRESENTATION {
        uuid id PK
        uuid tenant_id FK
        uuid appearance_entity_id FK
        uuid event_entity_id FK
        int position
        boolean is_shared
    }
    SCENE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid period_entity_id FK "nullable"
    }
    SCENE_APPEARANCE {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid session_entity_id FK
        uuid scene_entity_id FK
        int position
        boolean is_shared
        string play_status
        int played_position "nullable"
    }
    SCENE_BEING {
        uuid scene_entity_id PK,FK
        uuid being_entity_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    SCENE_EVENT {
        uuid scene_entity_id PK,FK
        uuid event_entity_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    SCENE_FACT {
        uuid scene_entity_id PK,FK
        uuid fact_entity_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    SESSION_CHARACTER {
        uuid session_entity_id PK,FK
        uuid player_id PK,FK
        uuid character_entity_id PK,FK
        uuid tenant_id FK
    }
    SESSION_EVENT {
        uuid session_entity_id PK,FK
        uuid event_entity_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    SESSION_FACT {
        uuid session_entity_id PK,FK
        uuid fact_entity_id PK,FK
        uuid tenant_id FK
        boolean is_shared
    }
    SESSION_GM {
        uuid session_entity_id PK,FK
        uuid user_id PK,FK
        uuid tenant_id FK
    }
    SESSION_PLAYER {
        uuid session_entity_id PK,FK
        uuid player_id PK,FK
        uuid tenant_id FK
        uuid campaign_id FK
    }
    SESSION_SEQUENCE {
        uuid session_entity_id PK,FK
        uuid tenant_id FK
        uuid campaign_id FK
        int position
    }
    STORY_SESSION {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid campaign_id FK
        date real_date "nullable"
        uuid start_period_id FK "nullable"
    }
```

## Writing

```mermaid
erDiagram
    ENTITY ||..o{ BOOK : "entity_id"
    ENTITY ||..o{ EDITION : "entity_id"
    BOOK ||..o{ EDITION : "book_entity_id"
    ENTITY ||..o{ CHAPTER : "entity_id"
    ENTITY ||..o{ MANUSCRIPT_PLACEMENT : "parent_entity_id"
    ENTITY ||..o{ MANUSCRIPT_PLACEMENT : "child_entity_id"
    PAYLOAD |o..o{ MANUSCRIPT_PLACEMENT : "before_payload_id"
    ENTITY ||..o{ SCENE_TELLING : "entity_id"
    SCENE ||..o{ SCENE_TELLING : "scene_entity_id"
    BEING |o..o{ SCENE_TELLING : "viewpoint_entity_id"
    BEING ||..o{ WRITING_BIOGRAPHY : "entity_id"
    INFORMATION ||..o{ MANUSCRIPT_REVISION : "information_id"
    ENTITY ||..o{ MANUSCRIPT_MOVE : "entry_id"
    ENTITY ||..o{ MANUSCRIPT_EXTRACTION : "source_id"
    ENTITY ||..o{ MANUSCRIPT_EXTRACTION : "chapter_id"
    ENTITY ||..o{ MANUSCRIPT_SPLIT : "entry_id"
    PAYLOAD ||..o{ MANUSCRIPT_SPLIT : "first_payload_id"
    PAYLOAD ||..o{ MANUSCRIPT_SPLIT : "second_payload_id"
    EDITION ||..o{ WRITING_REVIEW_GRANT : "edition_id"
    APP_USER ||..o{ WRITING_REVIEW_GRANT : "user_id"
    ENTITY ||..o{ WRITING_COMMENT : "entry_id"
    WRITING_COMMENT |o..o{ WRITING_COMMENT : "parent_id"
    PAYLOAD |o..o{ WRITING_COMMENT : "payload_id"
    APP_USER |o..o{ WRITING_COMMENT : "resolved_by"
    ENTITY ||..o{ CARRIER : "entity_id"
    CARRIER ||..o{ CARRIER_COVERAGE : "carrier_id"
    ENTITY |o..o{ CARRIER_COVERAGE : "target_entity_id"
    PAYLOAD |o..o{ CARRIER_COVERAGE : "target_payload_id"
    PAYLOAD |o..o{ CARRIER_COVERAGE : "before_payload_id"
    ENTITY ||..o{ MANUSCRIPT_NUMBERING : "entity_id"
    ENTITY ||..o{ MANUSCRIPT_CONTENTS : "entity_id"
    ENTITY ||..o{ MANUSCRIPT_REPOSITORY_UPDATE : "entry_id"
    ENTITY ||..o{ MANUSCRIPT_GOAL : "entry_id"
    APP_USER ||..o{ MANUSCRIPT_GOAL : "author_id"
    ENTITY ||..o{ MANUSCRIPT_REDIRECT : "source_id"
    ENTITY |o..o{ MANUSCRIPT_REDIRECT : "destination_id"
    PAYLOAD |o..o{ MANUSCRIPT_REDIRECT : "payload_id"
    ENTITY |o..o{ MANUSCRIPT_REDIRECT : "child_id"
    ENTITY ||..o{ MANUSCRIPT_JOIN : "source_id"
    ENTITY ||..o{ MANUSCRIPT_JOIN : "destination_id"
    ENTITY ||..o{ MANUSCRIPT_SCENE_EXTRACTION : "source_id"
    ENTITY ||..o{ MANUSCRIPT_SCENE_EXTRACTION : "scene_id"
    ENTITY ||..o{ MANUSCRIPT_SCENE_EXTRACTION : "telling_id"
    CHAPTER ||..o{ MANUSCRIPT_ALTERNATIVES : "entity_id"
    MANUSCRIPT_PLACEMENT ||..o{ MANUSCRIPT_ALTERNATIVES : "chosen_entity_id, entity_id"
    ENTITY ||..o{ MANUSCRIPT_ALTERNATIVES_KEEP : "entry_id"
    ENTITY ||..o{ MANUSCRIPT_BYLINE : "entity_id"
    ENTITY |o..o{ MANUSCRIPT_BYLINE : "named_entity_id"
    ENTITY ||..o{ MANUSCRIPT_LOOK : "entity_id"
    INFORMATION ||..o{ MANUSCRIPT_PASSAGE : "information_id"
    PAYLOAD |o..o{ MANUSCRIPT_PASSAGE : "before_payload_id"
    ENTITY ||..o{ MANUSCRIPT_PASSAGE_CHANGE : "entry_id"
    ENTITY ||..o{ MANUSCRIPT_SLOT : "entity_id"
    BOOK {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    CARRIER {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    CARRIER_COVERAGE {
        uuid id PK
        uuid tenant_id FK
        uuid carrier_id FK
        uuid target_entity_id FK "nullable"
        uuid target_payload_id FK "nullable"
        uuid before_payload_id FK "nullable"
        int position
    }
    CHAPTER {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    EDITION {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid book_entity_id FK
        int issue_number "nullable"
    }
    MANUSCRIPT_ALTERNATIVES {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid chosen_entity_id FK
    }
    MANUSCRIPT_ALTERNATIVES_KEEP {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        string request_hash
        json checkpoint
    }
    MANUSCRIPT_BYLINE {
        uuid id PK
        uuid tenant_id FK
        uuid entity_id FK
        int position
        uuid named_entity_id FK "nullable"
        string name "nullable"
    }
    MANUSCRIPT_CONTENTS {
        uuid entity_id PK,FK
        uuid tenant_id FK
        json settings
    }
    MANUSCRIPT_EXTRACTION {
        uuid id PK
        uuid tenant_id FK
        uuid source_id FK
        uuid chapter_id FK
        string request_hash
        json checkpoint
    }
    MANUSCRIPT_GOAL {
        uuid entry_id PK,FK
        uuid author_id PK,FK
        string scope PK
        uuid tenant_id FK
        int target_words "nullable"
        int version
    }
    MANUSCRIPT_JOIN {
        uuid id PK
        uuid tenant_id FK
        uuid source_id FK
        uuid destination_id FK
        string request_hash
        json checkpoint
    }
    MANUSCRIPT_LOOK {
        uuid entity_id PK,FK
        uuid tenant_id FK
        string look
    }
    MANUSCRIPT_MOVE {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        string request_hash
        json acknowledgement
        json checkpoint
    }
    MANUSCRIPT_NUMBERING {
        uuid entity_id PK,FK
        uuid tenant_id FK
        json settings
    }
    MANUSCRIPT_PASSAGE {
        uuid information_id PK,FK
        uuid tenant_id FK
        uuid before_payload_id FK "nullable"
        int position
    }
    MANUSCRIPT_PASSAGE_CHANGE {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        uuid passage_id
        string kind
        string request_hash
        json record
    }
    MANUSCRIPT_PLACEMENT {
        uuid child_entity_id PK,FK
        uuid tenant_id FK
        uuid parent_entity_id FK
        uuid before_payload_id FK "nullable"
        int position
    }
    MANUSCRIPT_REDIRECT {
        uuid source_id PK,FK
        uuid tenant_id FK
        uuid destination_id FK "nullable"
        uuid payload_id FK "nullable"
        uuid child_id FK "nullable"
    }
    MANUSCRIPT_REPOSITORY_UPDATE {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        json checkpoint
    }
    MANUSCRIPT_REVISION {
        uuid id PK
        uuid tenant_id FK
        uuid information_id FK
        int transaction_id
        json snapshot
    }
    MANUSCRIPT_SCENE_EXTRACTION {
        uuid id PK
        uuid tenant_id FK
        uuid source_id FK
        uuid scene_id FK
        uuid telling_id FK
        string request_hash
        json checkpoint
    }
    MANUSCRIPT_SLOT {
        uuid entity_id PK,FK
        uuid tenant_id FK
        string slot
    }
    MANUSCRIPT_SPLIT {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        uuid first_payload_id FK
        uuid second_payload_id FK
        string request_hash
        string first_digest "nullable"
        string second_digest "nullable"
    }
    SCENE_TELLING {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid scene_entity_id FK
        uuid viewpoint_entity_id FK "nullable"
        boolean uses_scene_manuscript
        boolean shows_title
    }
    WRITING_BIOGRAPHY {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    WRITING_COMMENT {
        uuid id PK
        uuid tenant_id FK
        uuid entry_id FK
        uuid parent_id FK "nullable"
        uuid payload_id FK "nullable"
        string quote "nullable"
        string content
        int version
        datetime resolved_at "nullable"
        uuid resolved_by FK "nullable"
    }
    WRITING_REVIEW_GRANT {
        uuid edition_id PK,FK
        uuid user_id PK,FK
        uuid tenant_id FK
    }
```

## Locations, Maps, connections and frames

```mermaid
erDiagram
    ENTITY ||..o{ LOCATION : "entity_id"
    LOCATION ||..o{ LOCATION_PART : "child_entity_id"
    LOCATION ||..o{ LOCATION_PART : "parent_entity_id"
    ENTITY ||..o{ ENTITY_LOCATION : "entity_id"
    LOCATION ||..o{ ENTITY_LOCATION : "location_entity_id"
    ENTITY ||..o{ MAP : "entity_id"
    LOCATION |o..o{ MAP : "subject_entity_id"
    MAP ||..o{ MAP_PLACEMENT : "map_entity_id"
    ENTITY ||..o{ MAP_PLACEMENT : "entry_entity_id"
    MAP ||..o{ MAP_LAYER : "map_entity_id"
    INFORMATION ||..o{ MAP_LAYER : "information_id"
    ENTITY ||..o{ CONNECTION : "entity_id"
    ENTITY ||..o{ CONNECTION : "end_a"
    ENTITY ||..o{ CONNECTION : "end_b"
    ENTITY ||..o{ FRAME : "entity_id"
    ENTITY ||..o{ ENTITY_FRAME : "entity_id"
    FRAME ||..o{ ENTITY_FRAME : "frame_entity_id, axis"
    CONNECTION {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid end_a FK
        uuid end_b FK
        boolean one_way "nullable"
    }
    ENTITY_FRAME {
        uuid entity_id PK,FK
        string axis PK,FK
        uuid frame_entity_id FK
        uuid tenant_id FK
    }
    ENTITY_LOCATION {
        uuid entity_id PK,FK
        uuid location_entity_id FK
        uuid tenant_id FK
    }
    FRAME {
        uuid entity_id PK,FK
        string axis PK
        uuid tenant_id FK
    }
    LOCATION {
        uuid entity_id PK,FK
        uuid tenant_id FK
    }
    LOCATION_PART {
        uuid child_entity_id PK,FK
        uuid parent_entity_id FK
        uuid tenant_id FK
        float level_ordinal "nullable"
    }
    MAP {
        uuid entity_id PK,FK
        uuid tenant_id FK
        json system
        uuid subject_entity_id FK "nullable"
        string theme_hint "nullable"
        json view "nullable"
    }
    MAP_LAYER {
        uuid map_entity_id PK,FK
        int position PK
        uuid information_id FK
        uuid tenant_id PK,FK
        json calibration "nullable"
        float opacity "nullable"
        bytes reviewed_sha256 "nullable"
    }
    MAP_PLACEMENT {
        uuid map_entity_id PK,FK
        uuid entry_entity_id PK,FK
        uuid tenant_id FK
        json geometry
        string role "nullable"
        json style "nullable"
        int z
        int bytes
        float minx
        float miny
        float maxx
        float maxy
    }
```

## Clocks

```mermaid
erDiagram
    ENTITY ||..o{ CLOCK : "entity_id"
    STORY_EVENT ||..o{ EVENT_CLOCK_READING : "event_entity_id"
    CLOCK ||..o{ EVENT_CLOCK_READING : "clock_entity_id"
    CALENDAR ||..o{ CALENDAR_RECKONING : "calendar_entity_id"
    CLOCK ||..o{ CALENDAR_RECKONING : "clock_entity_id"
    CLOCK ||..o{ CLOCK_RELATIONSHIP : "clock_entity_id"
    CLOCK ||..o{ CLOCK_RELATIONSHIP : "reference_clock_entity_id"
    CALENDAR_RECKONING {
        uuid calendar_entity_id PK,FK
        uuid clock_entity_id PK,FK
        uuid tenant_id FK
        boolean ticking
        json data
        boolean is_shared
    }
    CLOCK {
        uuid entity_id PK,FK
        uuid tenant_id FK
        boolean ticking
    }
    CLOCK_RELATIONSHIP {
        uuid clock_entity_id PK,FK
        uuid reference_clock_entity_id PK,FK
        uuid tenant_id FK
        boolean ticking
        json data
        boolean is_shared
    }
    EVENT_CLOCK_READING {
        uuid event_entity_id PK,FK
        uuid clock_entity_id PK,FK
        uuid tenant_id FK
        boolean ticking
        json data
        boolean is_shared
    }
```

## Relationships and Social Webs

```mermaid
erDiagram
    ENTITY ||..o{ RELATIONSHIP : "entity_id"
    ENTITY ||..o{ RELATIONSHIP : "end_a"
    ENTITY ||..o{ RELATIONSHIP : "end_b"
    STORY_EVENT |o..o{ RELATIONSHIP : "starts_at"
    STORY_EVENT |o..o{ RELATIONSHIP : "ends_at"
    RELATIONSHIP ||..o{ RELATIONSHIP_THROUGH : "relationship_entity_id"
    RELATIONSHIP ||..o{ RELATIONSHIP_THROUGH : "via_entity_id"
    ENTITY ||..o{ SOCIAL_WEB : "entity_id"
    STAT_DEFINITION |o..o{ SOCIAL_WEB : "standing_stat_id"
    STORY_EVENT |o..o{ SOCIAL_WEB : "as_of_event"
    SOCIAL_WEB ||..o{ SOCIAL_WEB_ENTRY : "web_entity_id"
    ENTITY ||..o{ SOCIAL_WEB_ENTRY : "entry_entity_id"
    SOCIAL_WEB ||..o{ SOCIAL_WEB_TYPE : "web_entity_id"
    ENTITY ||..o{ SOCIAL_WEB_TYPE : "type_entity_id"
    RELATIONSHIP {
        uuid entity_id PK,FK
        uuid tenant_id FK
        uuid end_a FK
        uuid end_b FK
        boolean one_way "nullable"
        uuid starts_at FK "nullable"
        uuid ends_at FK "nullable"
    }
    RELATIONSHIP_THROUGH {
        uuid relationship_entity_id PK,FK
        int step PK
        uuid via_entity_id FK
        uuid tenant_id FK
    }
    SOCIAL_WEB {
        uuid entity_id PK,FK
        uuid tenant_id FK
        string layout
        int layout_seed
        string theme_hint "nullable"
        json view "nullable"
        uuid standing_stat_id FK "nullable"
        uuid as_of_event FK "nullable"
    }
    SOCIAL_WEB_ENTRY {
        uuid web_entity_id PK,FK
        uuid entry_entity_id PK,FK
        uuid tenant_id FK
        float x "nullable"
        float y "nullable"
    }
    SOCIAL_WEB_TYPE {
        uuid web_entity_id PK,FK
        uuid type_entity_id PK,FK
        uuid tenant_id FK
    }
```

## Rules the lines do not show

- **Tenant isolation:** tenant data has `tenant_id` and `FORCE ROW LEVEL SECURITY`, read through a restricted app role (ADR 0002, 0021). Tenant-to-tenant foreign keys include `tenant_id` (ADR 0117). `repository_subscription` is the deliberate cross-tenant grant table, with policies on both ends.
- **Inheritance:** `entity_prototype.position` orders parents and breaks equal-distance, equal-priority stat ties (ADR 0266). Cycles are refused by database triggers.
- **Stat values and roles:** an `entity_stat` holds one own value in the column of its stat's type, or, for a dice value, `dice_count`, `dice_sides`, `dice_drop_mode` and `dice_drop_count` instead (ADR 0462). `entity_stat_change` is a bounded, private history of own-value steps for a being's sheet and is never copied or released (ADR 0525). `stat_definition.role` and `stat_group.role` are closed words the API reads a stat or group by, at most one holder per library (ADR 0449).
- **Computed stats:** one `computed_stat` row per entry and definition says the stat is computed, and exactly one formula table holds how: comparison, contents, linear, sum, product, ratio, min/max (`computed_stat_extremum`), select, dice and dice value. The `_term`, `_input`, `_factor` and `_step` tables are the ordered parts of their formula. Nothing stores a computed value (ADR 0104, 0444 to 0447, 0463, 0464).
- **Game systems and templates:** a `system` names a game system in a library, and its slug prefixes the names of its stats; `stat_group.system_id` and `campaign.system_id` are optional (ADR 0448, 0452). A `template` is a sheet as data: a filter (`required_kind`, `required_ancestor_entry_id`) and ordered `template_slot` rows, each a stat group, a stat list, information, held things, features or tags, with `template_slot_stat` and `template_slot_exclusion` naming stats; a template describes a view and changes no data (ADR 0451). Systems, templates and their slots are content that copies and releases carry, tracked by `repository_copy_link_system` and `repository_copy_link_template` (ADR 0453, 0469).
- **Features and grants:** `feature` and `feature_instance` are entry kinds: a feature is the prototype, an instance is what one holder has, contained by the holder and inheriting the feature's stats (ADR 0454). A `grant_rule` hangs on a source entry and offers options, either an explicit list (`grant_rule_option`) or the features under `option_category_entry_id`, under `grant_rule_condition` rows; `feature_prerequisite` is what a feature needs of a holder (ADR 0455). A `grant_record` says how a holder came to have a feature: by a rule, or by an award with no rule, and a revoked record keeps the feature and loses its instance (ADR 0456); `tenant.controllers_award_features` lets a holder's controller make an award (ADR 0467). All of these are content that copies and releases carry.
- **Knowledge and visibility:** public, character, player and group audiences determine which information a caller reads (ADR 0028, 0109); the lines do not imply access. A content reference is keyed by its textual target, not a foreign key to the entity it resolves to (ADR 0110).
- **Repositories:** a repository is a tenant of kind `repository`, with no campaigns. Copies have local rows, plain source identifiers and snapshots; source identifiers deliberately outlive the source repository. Attachments carry parents a bridge adds to copied entries (ADR 0118 to 0121, 0172).
- **Releases:** release documents and blobs preserve public content; `tenant.current_release_id` selects the current release, with retention and rollback (ADR 0214, 0288). Private repository reads remain live. Public reads and previews use the current document and the read/preview gates (ADR 0286, 0287, 0293).
- **Calendars:** a calendar's `definition` is a validated document (ADR 0308). A `calendar_period` row exists only once something is authored against it; browsing a year creates none, and `entry_calendar_period` is the date association of an entry (ADR 0309). An observance stores a rule, never its occurrences (ADR 0310). `calendar_import` is local provenance and retry receipts for a CLI import, not content (ADR 0311).
- **Events and Facts:** `event_relationship` stores explicit `order` and `causes` assertions between Events with a per-assertion `is_shared`; the order a reader sees is derived from them (ADR 0312, 0315). `event_participant` records who took part and nothing more: `event_learning` is a separate, optional record of what a participant learned (ADR 0313, 0314), and `lived_before` is a being's own lived order, anchored to two of its participations (ADR 0319). `entity_audience` and `entity_knowledge` hold the explicit outer audience of an entry such as an Event or Fact (ADR 0305, 0316). `event_group_creation` is a retry receipt for creating a group from an Event's participants.
- **Sessions and Scenes:** a Session belongs to one campaign; its GMs, players and the characters players bring are explicit rows. A Scene is reusable and carries its own references (`scene_fact`, `scene_event`, `scene_being`); a `scene_appearance` places one in a Session, with its own preparation `position`, optional played position and sharing flag (ADR 0317, 0318). References and presentations record no learning, participation or lived order. Repository copies and releases carry the reusable rows (calendars, periods, observances, Events, Facts, Scenes and their references, lived-before assertions); the operational rows (`story_session`, `session_*`, `scene_appearance`, `event_presentation`, `calendar_import`, `event_group_creation`, `release_fanout`) are local and never copied (`copyable_tables.py`).
- **Writing:** `book`, `edition`, `chapter` and `scene_telling` are entry kinds; `manuscript_placement` orders chapters and tellings under a parent in a graph of its own, separate from containment and prototypes, with `before_payload_id` interleaving a placement among the parent's text and picture payloads (ADR 0327, 0341, 0342). `manuscript_revision`, `manuscript_move`, `manuscript_extraction`, `manuscript_scene_extraction`, `manuscript_join`, `manuscript_split`, `manuscript_passage_change`, `manuscript_alternatives_keep` and `manuscript_repository_update` are private recovery history and retry receipts, never repository content (ADR 0378, 0438, 0543, 0566). Review grants and comments are operational: a grant names one user for one Edition and creates no membership (ADR 0328, 0343 to 0347); a `writing_comment` is one message of a thread on a part, or a reply to it (`parent_id`), on one of its blocks (`payload_id`, cleared when the block goes) and on the words selected (`quote`), and is never copied, released or exported (ADR 0567). An Edition may carry an `issue_number` (ADR 0545). `manuscript_look` and `manuscript_slot` hold the look of an Edition, or of a Chapter or Scene that stands alone, and a newspaper piece's slot on the page, a row only where it is not Plain or Column (ADR 0544, 0553); `manuscript_byline` lists who wrote a part in the world, each an entry or a typed name (ADR 0564); `manuscript_passage` places a restricted passage, an Information with an audience of its own, in its entry's outline (ADR 0546); `manuscript_alternatives` makes a Chapter a slot of rival Scene tellings with one chosen (ADR 0566). These five are content that copies and releases carry.
- **Carriers, joins, numbering and goals:** `carrier` is an entry kind and `carrier_coverage` is its ordered list of references, each to one whole entry (`target_entity_id`) or one manuscript payload (`target_payload_id`), never both; `before_payload_id` interleaves a reference among the Carrier's own text, and coverage grants no access and cannot form a cycle, since a Carrier is not a target (ADR 0379). `manuscript_redirect` is left by joining a Chapter into another: it names the destination and the first moved element (`payload_id` or `child_id`, not both); deleting either clears that column and keeps the marker, so the joined source stays joined (ADR 0348, 0374). `manuscript_numbering` and `manuscript_contents` hold the numbering policy and the structural contents settings of an Edition or Chapter as validated JSON, presentation only (ADR 0380, 0381). `manuscript_goal` is one personal word target per library, account, entry and scope (`direct` or `assembled`); it is operational and never copied or released (ADR 0383). The other five tables here are content that copies and releases carry, with remapped identifiers.
- **Locations, Maps, connections and frames:** `location_part` is a single-parent tree of its own and `entity_location` says an entry is at a Location now; neither is containment and neither feeds a GM's reach (ADR 0330, 0333). A `map_placement` is where an entry is drawn, never where it is; `map_layer` points at an Information of the Map and shows its first picture, at most eight per Map (ADR 0336, 0361). A `connection` is an entry with two ends and no other kind; deleting an end removes the marker and leaves the entry (ADR 0363). `frame` is a designation on an entry, not a kind, and `entity_frame` puts an entry on at most one frame per axis; the axis is part of the key and the axes are a closed list in code (ADR 0369).
- **Clocks:** a Clock is an entry that is ticking or timeless, and readings, reckonings and relationships may reference only ticking ones (the `ticking` column is part of their keys). A relationship is stored once per unordered pair (`clock_entity_id` sorts before `reference_clock_entity_id`). Rows start private (`is_shared`), derived readings are never stored, and none of these tables says anything about Event order (ADR 0320, 0321).
- **Relationships:** a `relationship` is an entry with two ends of any kind and no other kind; `one_way` is null for a tie both ways and true from `end_a` to `end_b`, the ends differ, and an end is never itself a relationship. Deleting an end removes the marker and leaves the entry (ADR 0399). Its type is a prototype and a standing is a stat on the entry, so neither has a table; the four `relationship_*_stat_id` columns of `tenant` say which stat definitions mark a type as directed, give the verb from each end, and mark it as meaning membership (ADR 0400, 0533). A standing's scale is the optional `min_value` and `max_value` of its stat definition, checked on write and never applied to a computed value (ADR 0403). `starts_at` and `ends_at` name Events that bound the tie in time and set no order; deleting an Event clears only that column (ADR 0405). A relationship to a group says a role or standing, never membership, which stays `group_member`; no relationship feeds access, knowledge or reach (ADR 0401). `relationship_through` is an authored, ordered, acyclic chain of the relationships another one is stated to hold through; nothing derives anything from it (ADR 0402).
- **Social Webs:** a `social_web` is an entry that shows exactly the entries with a `social_web_entry` row, drawn at `x` and `y` when placed by hand (both set or both null). Its edges are the visible relationships between members, limited to the `social_web_type` entries when it has any. `layout` names an engine from a closed list in code, and `standing_stat_id` and `as_of_event` save the matrix's standing and date lens, cleared when their target is deleted. A web says what it shows, not what is true, and gives access to nothing (ADR 0406, 0407). These tables and `relationship` and `relationship_through` are content that copies and releases carry.
- **Credentials:** personal tokens and device authorizations belong to a user, not a tenant; only hashes of credentials are stored (ADR 0268).
- **Activity:** logs and change-feed records keep identifiers of deleted objects without foreign keys to those objects. A notification can later be marked read; its `read_at` changes even though its authored message stays fixed (ADR 0058, 0099).
- **Saved views:** a `saved_view` is one person's named setting of a list (`app`, `list`, `query`) in one library; only its owner reads it, and it is never copied or released (ADR 0532).
