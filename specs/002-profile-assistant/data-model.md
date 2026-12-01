# Data Model: Profile Assistant (002)

All tables cascade with `users`; every query is scoped by `user_id` (directly or via the conversation).

## assistant_conversations
| column | type | rules |
|---|---|---|
| user_id | uuid FK users CASCADE | |
| job_description_id | uuid NULL FK job_descriptions CASCADE | NULL = general conversation |
| sdk_history | jsonb NOT NULL default `[]` | agent input items (last 40), replayed into `run()` |
| declined_keywords | text[] NOT NULL default `{}` | normalized keywords the user said they lack |
| created_at, updated_at | timestamptz | |

Unique: one general conversation per user (`UNIQUE (user_id) WHERE job_description_id IS NULL`) and one per job
(`UNIQUE (user_id, job_description_id) WHERE job_description_id IS NOT NULL`).

## assistant_messages
| column | type | rules |
|---|---|---|
| conversation_id | uuid FK CASCADE | |
| role | varchar(10) CHECK in (`user`, `assistant`) | |
| text | text NOT NULL | ≤ 4,000 chars for user messages |
| created_at | timestamptz | index `(conversation_id, created_at)` |

## profile_change_proposals
| column | type | rules |
|---|---|---|
| conversation_id | uuid FK CASCADE | |
| user_id | uuid FK users CASCADE | denormalized for scoping |
| type | varchar(30) CHECK in (`add_skill`, `remove_skill`, `add_bullet`, `add_certification`) | |
| payload | jsonb NOT NULL | per type (contracts/assistant.md) |
| source_message_ids | uuid[] NOT NULL | user messages the proposal is based on |
| status | varchar(10) CHECK in (`pending`, `applied`, `rejected`, `failed`) default `pending` | |
| error_code | varchar(60) NULL | e.g. `ALREADY_EXISTS`, `NOT_FOUND`, `STALE` |
| created_at, decided_at | timestamptz | |

State: `pending → applied | rejected | failed`; terminal states are final (approving twice is a 409).
Clearing a conversation deletes its messages, pending proposals and history; decided proposals are deleted with it
(their profile effects remain).
