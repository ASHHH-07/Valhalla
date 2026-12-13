# Valhalla wire protocol

Use a same-origin browser WebSocket at `/ws`. Each client frame is one unfragmented JSON object, at most 1024 bytes. The discriminator is `t`. IDs and durations are unsigned numbers. Durations and uptime use seconds. The application has no HTTP credential endpoint.

| Client command | Other fields | Response |
| --- | --- | --- |
| login | user, code | welcome with token, state, then visible history |
| resume | token | rotated welcome or ended |
| ping | none | pong with up |
| msg | seq, text, room or to, optional reply message ID | msg echo and authorized fan-out |
| typing | room or to | typing to others in that conversation |
| profile | name, status, color from 0 to 3 | ok, state |
| create | name, desc, limit, ttl | state and invite containing room ID and code |
| join | code | state, joined and visible history |
| rotate, leave, delete | room | invite or ok |
| timer | room, ttl | ok and state |
| stats | none | administrator stats |
| kick | id | ends the targeted session |
| clear | none | clear to all and ok |
| password | kind of invite (6–63 characters) or admin (16–63), plus code | ok then restart |
| restart | confirm set to true | ok then restart |
| logout | none | ended |

The server supplies identity, permissions, monotonic message IDs, uptime and expiry. A state snapshot includes me, admin, seq, up, users and only the recipient's rooms. Presence updates accompany connections and departures. Messages include id, from, name, color, at, text, ttl, reply, room, to and past. A direct message has room zero. A group message has to zero. A live echo carries the sender's seq. Increment it across all conversations in a session. Do not automatically retry unacknowledged messages. Refresh from history after reconnecting.

A heartbeat is sent every 15 seconds. The server closes sockets silent for more than 50 seconds. The browser retries with increasing delays up to 12 seconds. Invalid commands may return error with a human-readable message. Invalid WebSocket frames may terminate the connection.
