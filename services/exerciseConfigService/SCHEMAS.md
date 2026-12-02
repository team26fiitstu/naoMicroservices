# Exercise and choreography file formats

- Exercise and choreography documents are JSON files stored under
  `EXERCISES_DIR`.
- Their Draft 2020-12 JSON Schemas are in `app/schemas/`.
- `$schema` identifies the JSON Schema draft; `schema_version` identifies the
  NAOMI document format.

## Exercise config

Schema: `app/schemas/exercise-config.schema.json`  
File: `<exercise-id>/config.json`

Version 1 fields:

- Required:
  - `schema_version`: `1`.
  - `id`: the eight-character exercise ID.
  - `name`: non-empty exercise name.
  - `created_at`: timestamp string.
  - `pose_engine`: `mediapipe` or `yolo`.
  - `repetitions`: positive integer.
  - `frame_sequence`: non-negative frame IDs in playback order. Repeated IDs
    are allowed.
- Optional:
  - `source`: `video`, `image`, or `poses`; inferred from original media when
    absent in legacy configs.
  - `video_range`.
  - `calories`.
  - `description`.
- Additional properties are allowed so existing custom config fields remain
  preserved.

Validation:

- Schema validation rejects invalid exercise configs during creation and updates,
  before writing the config. Frame changes validate the existing config before
  changing frame files. Validation failures return HTTP 400 with error details.
- Config reads and successful updates return a computed `invalid_schema` boolean.
  A schema mismatch does not reject a read. Updating config fields can repair an
  invalid config if the resulting config satisfies the schema. Existing route
  checks for update fields and frame references still apply.
- Exercise lists include invalid configs with `invalid_schema: true` and safe
  defaults for malformed summary fields. Malformed JSON and non-object configs
  return an invalid placeholder with the directory ID when opened.
- `invalid_schema` is response metadata and is never written to `config.json`.

Version handling:

- If an older config has no `schema_version`, the service treats it as version
  `1` when reading or writing it.
- New exercise configs store `schema_version: 1` explicitly.
- No bulk migration is required.
- Timestamps remain strings so older timezone-naive values remain valid; new
  records use UTC ISO 8601.

## Choreography

Schema: `app/schemas/choreography.schema.json`  
File: `EXERCISES_DIR/_choreographies/<choreography-id>.json`

Version 1 document fields:

- `schema_version`: `1`.
- `id`: generated eight-character choreography ID.
- `name`: non-empty choreography name.
- `initial_state`: ID of a state in this graph.
- `states`: non-empty list of states.
- `transitions`: list of transitions; it can be empty.
- `created_at` and `updated_at`: generated timestamp strings.

State fields:

- `id`: unique graph state ID, such as `s1`.
- `exercise_id`: string ID of an existing exercise (eight lowercase
  hexadecimal characters).
- `label`: non-blank display label, unique within the graph after trimming
  surrounding whitespace.
- `x` and `y`: editor coordinates.

Transition fields:

- `id`: non-empty transition ID.
- `from` and `to`: state IDs in this graph. Each state can have at most one
  outgoing transition, including a self-transition. Multiple incoming
  transitions are allowed. Existing graphs with several outgoing transitions
  can retain or remove those transitions when edited.
- `label`: non-blank transition label. On read, a legacy whitespace-only label
  is replaced by the transition ID so the graph can still be edited.
- `bend_points` (optional): ordered editor coordinates from source to target.
  Each entry has finite numeric `x` and `y` values. Omit the field or use an empty
  array to let the editor route the transition automatically.
- Transitions do not contain conditions or repetition counters.

Validation and version handling:

- Both creation and replacement validate the choreography schema and graph
  relationships. Invalid requests return HTTP 400 without changing stored files.
- If `schema_version` is missing on create/update requests or in a stored
  document, the service treats it as version `1`.
- Newly written choreography files store `schema_version: 1` explicitly.
- The service rejects properties that are not defined by the choreography
  schema.
- It also checks relationships the JSON Schema cannot express: referenced
  exercises exist, state and transition IDs are unique, state labels are
  unique, `initial_state` names a state in the graph, and transition endpoints
  name states in the graph.
- State IDs identify graph nodes independently of exercise IDs. Several
  states may reference the same exercise, provided their IDs and labels differ.
