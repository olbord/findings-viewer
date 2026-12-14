## Mapping

| Key | English | Estonian | Parameters |
| --- | --- | --- | --- |
| `low_confidence` | Low confidence, single source. | Allikas on ebakindel, vajab kontrolli. | source_count: `single`, none |
| `registered_before_incident` | Registered three days before the incident. | Domeen registreeriti kolm päeva enne rünnakut. | lead_time: `3 days` |
| `beaconing` | Observed beaconing every 300s. | Täheldati majakasignaali iga 300 s järel. | interval: `300s` |
| `phishing_kit_config` | Seen in phishing kit config for {entity}. | Leitud õngitsuskomplekti seadistusest: {entity}. | entity |
| `c2_range` | {entity} resolved to known C2 range. | {entity} lahendus teadaolevasse C2-vahemikku. | entity |
| `leaked_chat_mention` | Mentioned twice in leaked chat export. | Mainitud kaks korda lekkinud vestluse ekspordis. | count: `twice` |
| `reused_password_hash` | Linked to reused password hash. | Seotud korduvkasutatud parooliräsiga. | none |
| `same_paste` | Appears in the same paste as another case entity. | Esineb samas kleebises teise juhtumi olemiga. | none |
| `phishing_campaign_flag` | User was flagged in a phishing campaign. | Kasutaja märgiti õngitsuskampaanias. | none |
| `same_ip_message` | The message was sent from one and the same IP address. | Sõnum saadeti ühelt ja samalt IP-aadressilt. | none |
| `encrypted_file_on_server` | An encrypted file was found on the server. | Šifreeritud fail leiti serverist. | none |
| `night_logins` | The log showed repeated logins at night. | Žurnaal näitas korduvaid sisselogimisi öösel. | none |

## Parameter values

| Parameter | Values |
| --- | --- |
| entity (`phishing_kit_config`, `c2_range`) | `alias`, `domain`, `email`, `handle`, `ip`, `wallet` |
| interval | `300s` |
| lead_time | `3 days` |
| count | `twice` |
| source_count | `single`, none |