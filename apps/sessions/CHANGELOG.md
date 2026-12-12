# Changelog

## [1.1.0](https://github.com/ramsesoriginal/lorenzo/compare/sessions-v1.0.0...sessions-v1.1.0) (2026-12-12)


### Features

* **account-hub:** a campaign's Players and Links are real tables ([c2638d0](https://github.com/ramsesoriginal/lorenzo/commit/c2638d0368a657fae189f4061c9cb293b591b40e))
* **api-client:** the bell and the library switcher in every app (UI-H H7) ([ec27db1](https://github.com/ramsesoriginal/lorenzo/commit/ec27db1cbecef8bcecbdb73f49256afeda75fde3))
* **api:** a Session names its starting period, so Home reads none per row (ADR 0534) ([e7b76da](https://github.com/ramsesoriginal/lorenzo/commit/e7b76dafee4bd35651c1a9757cc4f401025e3e6d))
* **page-dom:** empty, loading and failed states follow ADR 0413 and D24 (UI-H H8) ([58bba45](https://github.com/ramsesoriginal/lorenzo/commit/58bba4575ef95a49cfdcefbe51244ab5c62177ab))
* **read-cache:** retry failed reads by themselves and say so ([a700924](https://github.com/ramsesoriginal/lorenzo/commit/a700924ebc227f8a5a1cffb2346126d04ad5637f))
* **sessions:** a player sets their character's confidence where they read a note (ADR 0548) ([604f4e7](https://github.com/ramsesoriginal/lorenzo/commit/604f4e793869bf8802ad05646c75563549170c0e))
* **sessions:** a Scene's page says where it is told in Writing ([6f90049](https://github.com/ramsesoriginal/lorenzo/commit/6f900494bf250b2e3a45960f01c950fbb7936963))
* **sessions:** kind and certainty in the note editor (RFC 0029) ([bad7db0](https://github.com/ramsesoriginal/lorenzo/commit/bad7db09efa65e7fc1daad04d581946890f12a7d))
* **sessions:** verdicts and retellings in the Kind and certainty section ([42a6265](https://github.com/ramsesoriginal/lorenzo/commit/42a6265e24db1252e848e1f6fdf7b484ea5e8b3a))
* **social:** verdicts and retellings in the Kind and certainty section ([3d3ee3c](https://github.com/ramsesoriginal/lorenzo/commit/3d3ee3cca5ed4f4b2791ce77f6b15cad64b556f9))


### Bug Fixes

* **sessions:** keep the read-view rule for Kind and certainty (ADR 0548 addendum) ([b6c35e1](https://github.com/ramsesoriginal/lorenzo/commit/b6c35e15d196f69d7356f5bf31ee08475eb92c48))
* **sessions:** the Kind and certainty summary is a full touch target ([743ea86](https://github.com/ramsesoriginal/lorenzo/commit/743ea8662b7b7bb74dabd8f30c165ef68be372d0))

## 1.0.0 (2026-10-29)


### Features

* **app-shell:** one header, skip link and page frame for Calendars and Sessions ([d96ad6c](https://github.com/ramsesoriginal/lorenzo/commit/d96ad6c87d22a4caff6223139f98d6e20b07e772))
* **app-shell:** one header, skip link and page frame for Calendars and Sessions ([9502064](https://github.com/ramsesoriginal/lorenzo/commit/95020642ab902847acff17bbd0002f2aa9d9ec49))
* **sessions:** a save draws again only the panels it changed ([58b2ed4](https://github.com/ramsesoriginal/lorenzo/commit/58b2ed4302c9318322257164f94e29b170e54243))
* **sessions:** a save draws again only the panels it changed ([17dc889](https://github.com/ramsesoriginal/lorenzo/commit/17dc889056ec038e4f76da25c85dd293468048ca))
* **sessions:** choose periods with the period picker ([bbc0904](https://github.com/ramsesoriginal/lorenzo/commit/bbc0904ba3896b5a58f337a0204625ca426ed372))
* **sessions:** choose periods with the period picker ([1696625](https://github.com/ramsesoriginal/lorenzo/commit/169662583c12c72fa90a9bc182808fe9a5ab22e3))
* **sessions:** choose periods with the period picker ([1ae23b0](https://github.com/ramsesoriginal/lorenzo/commit/1ae23b0d5c1c6628b8b13bf9d4d188c2e68a848a))
* **sessions:** connect reusable Scenes and Session world references ([0969e58](https://github.com/ramsesoriginal/lorenzo/commit/0969e5858bb7e6264e57b5d37667c024cfc55b63))
* **sessions:** connect reusable Scenes and Session world references ([ead4c38](https://github.com/ramsesoriginal/lorenzo/commit/ead4c387c3caf6fd1e5f2409838abd140923a9d4))
* **sessions:** connect reusable Scenes and Session world references ([9bb1bb2](https://github.com/ramsesoriginal/lorenzo/commit/9bb1bb228d00d5d118b20715851e0aed7db9cb32))
* **sessions:** prepare Sessions and Scenes with scoped notes ([87c0145](https://github.com/ramsesoriginal/lorenzo/commit/87c0145aa6470d7fcaadcc78ebb3e3ae7b18d5d6))
* **sessions:** prepare Sessions and Scenes with scoped notes ([3fe68f6](https://github.com/ramsesoriginal/lorenzo/commit/3fe68f6319c682294d4897b265277d30f3236e7c))
* **sessions:** record explicit Session and presentation order ([f0845ed](https://github.com/ramsesoriginal/lorenzo/commit/f0845edb50d1f5e184de65c5173282b3c3152c57))
* **sessions:** record explicit Session and presentation order ([3fe2faa](https://github.com/ramsesoriginal/lorenzo/commit/3fe2faa25a641fa6c010c41c1e52d8d4c7cff813))
* **sessions:** record independent lived-before participation evidence ([2320e75](https://github.com/ramsesoriginal/lorenzo/commit/2320e750381e20d606b78b6845344342329fc039))
* **sessions:** record independent lived-before participation evidence ([07f694b](https://github.com/ramsesoriginal/lorenzo/commit/07f694b285a294ddc1c30e1b9d237a59777626f5))
* **sessions:** record personal lived order with participation provenance ([8ee5328](https://github.com/ramsesoriginal/lorenzo/commit/8ee532892c2ba3add48501a49c5463d2700e2588))
* **sessions:** stand on the shared brand (ADR 0322) ([9fb9fdb](https://github.com/ramsesoriginal/lorenzo/commit/9fb9fdb1c93fdf379a5c8b357cd6c2a731c21475))


### Bug Fixes

* **sessions:** preserve drafts while reviewing concurrent edits ([2430b39](https://github.com/ramsesoriginal/lorenzo/commit/2430b394c279ca9d05087c53f527c1674f990173))
* **sessions:** preserve drafts while reviewing concurrent edits ([e54bef2](https://github.com/ramsesoriginal/lorenzo/commit/e54bef29fe07b0bce18dba38a2c5db9b36472388))
* **sessions:** preserve drafts while reviewing concurrent edits ([0e11f13](https://github.com/ramsesoriginal/lorenzo/commit/0e11f13c3193650ff1a4902b4bfdd5e659ad0ac1))


### Performance Improvements

* **sessions:** ask for every panel together, keep reads, open the roster on demand ([b0bf081](https://github.com/ramsesoriginal/lorenzo/commit/b0bf08182b5d636fd466a388a7250b7798a1689b))
* **sessions:** ask for every panel together, keep reads, open the roster on demand ([006cdd9](https://github.com/ramsesoriginal/lorenzo/commit/006cdd9c6e461c933a8fb7bd2497473ddde5b32a))
* **sessions:** read a Session ahead when its link is about to be followed ([f4f6924](https://github.com/ramsesoriginal/lorenzo/commit/f4f6924d02f0ba6cd07324015ab0a13e64b7e1f5))
* **sessions:** read a Session ahead when its link is about to be followed ([0aa61f8](https://github.com/ramsesoriginal/lorenzo/commit/0aa61f8e4b72e475bfc1c5cbbf6d7d454ee2ca47))
