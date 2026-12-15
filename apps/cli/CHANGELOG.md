# Changelog

## [1.0.0](https://github.com/ramsesoriginal/lorenzo/compare/cli-v0.1.0...cli-v1.0.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **api:** the review read no longer has `notes`, and PUT /writing/reviews/{edition_id}/notes/{note_id} is gone: notes are read and written through the comment routes. Writing's review page uses them.
* **api:** a Writing export's `format` is now `lorenzo-writing/1.1`, and its elements may be `alternatives` with `chosen_id` and `alternatives`.
* **api:** a Writing element's `kind` may now be `alternatives`, in every response that carries it.

### Features

* **api,writing:** alternatives in Writing: counter, switching, Use this one, Add an alternative (ADR 0566 A3) ([e0bdd9a](https://github.com/ramsesoriginal/lorenzo/commit/e0bdd9ae85f26d666708e54b2944e21db81e1c5c))
* **api:** a look kept on each Edition (ADR 0553 L1) ([bd69719](https://github.com/ramsesoriginal/lorenzo/commit/bd697196e459c809078a12581ef5e3e30a0654a5))
* **api:** a part says who wrote it (ADR 0564 B1) ([cb3d3c1](https://github.com/ramsesoriginal/lorenzo/commit/cb3d3c10fc81a4e6ebca366e82febbe3ae185768)), refs [#1587](https://github.com/ramsesoriginal/lorenzo/issues/1587)
* **api:** a Writing archive read back in, as a new work or a new Edition (ADR 0565, I1) ([b261f2f](https://github.com/ramsesoriginal/lorenzo/commit/b261f2f7b23d11b40b8e48f0b3fb089be12b7196))
* **api:** accept `alternatives` as a Writing element kind (ADR 0566 A1) ([37741d7](https://github.com/ramsesoriginal/lorenzo/commit/37741d79edbd528953cf0b8a51efe02ea67491e5))
* **api:** an Edition's own number and in-world date (ADR 0545 D1) ([1235e0d](https://github.com/ramsesoriginal/lorenzo/commit/1235e0dac416617e293963dffb2d0c157db808de)), refs [#1602](https://github.com/ramsesoriginal/lorenzo/issues/1602)
* **api:** an entry read says the way up to its work ([a278adf](https://github.com/ramsesoriginal/lorenzo/commit/a278adffe6e5628eac5a3b6ebce082839384e2a3))
* **api:** comments on a passage, in threads (ADR 0567, C1) ([13f7dd3](https://github.com/ramsesoriginal/lorenzo/commit/13f7dd34251542f660dcd401d7ed54e1c80ff5ef))
* **api:** newspaper slots and the Newspaper look (ADR 0544 N1) ([1d54a4b](https://github.com/ramsesoriginal/lorenzo/commit/1d54a4bb3372fef35e17c148eae27c6b2abf6ea8)), refs [#1595](https://github.com/ramsesoriginal/lorenzo/issues/1595)
* **api:** read a work as one of its readers (ADR 0569, R1) ([6f34518](https://github.com/ramsesoriginal/lorenzo/commit/6f34518fe9ee78fd9d3b504547618a5e436d4788))
* **api:** repository updates carry restricted passages (ADR 0546) ([57147b4](https://github.com/ramsesoriginal/lorenzo/commit/57147b440849182cb1a7ec8ecdcc0f31aee294ff))
* **api:** the Writing archive's format is `lorenzo-writing/1.1` (ADR 0566 A2) ([288e2de](https://github.com/ramsesoriginal/lorenzo/commit/288e2de1d93b8772b13a7ce7458589221e8accb2))
* **cli:** export an Edition's Book and a Scene appearance's Scene ([6ede659](https://github.com/ramsesoriginal/lorenzo/commit/6ede65947ef34b44583ad682cba04972040a47f1))
* **cli:** library document format 2 carries every kind and its data ([93a05cf](https://github.com/ramsesoriginal/lorenzo/commit/93a05cf069e582f197f37dcbd817e8ee14edff7a))
* **sessions:** a Scene's page says where it is told in Writing ([6f90049](https://github.com/ramsesoriginal/lorenzo/commit/6f900494bf250b2e3a45960f01c950fbb7936963))
* **social:** verdicts and retellings in the Kind and certainty section ([3d3ee3c](https://github.com/ramsesoriginal/lorenzo/commit/3d3ee3cca5ed4f4b2791ce77f6b15cad64b556f9))
* **writing:** bylines in Word, Markdown and the ZIP manifest (ADR 0564 B3) ([bb0ca7f](https://github.com/ramsesoriginal/lorenzo/commit/bb0ca7f7ebaa9e686f04bf2ba193531da9487c6c)), refs [#1589](https://github.com/ramsesoriginal/lorenzo/issues/1589)
* **writing:** cross-references to a part, written, drawn and exported (ADR 0568, X2) ([0932772](https://github.com/ramsesoriginal/lorenzo/commit/093277262eec7e81c988c07af10e48f8732eece7))
* **writing:** named styles and looks in Word and Markdown, out and in ([b273144](https://github.com/ramsesoriginal/lorenzo/commit/b27314486370bb221b30cd2c795a32ccefedea8d))
* **writing:** Reading as, in Read's head (ADR 0569, R2) ([3b800f0](https://github.com/ramsesoriginal/lorenzo/commit/3b800f047d16287df237051c255514289f156b69))
* **writing:** remove an alternative, or keep only one (ADR 0566 A4) ([3da8a5e](https://github.com/ramsesoriginal/lorenzo/commit/3da8a5e76861167f3ed88576e4440d5358c713c9))
* **writing:** the issue's dateline in Word, Markdown and print (ADR 0545 D3) ([0b329b5](https://github.com/ramsesoriginal/lorenzo/commit/0b329b5578025d034e22865278191eedd57f02f8))
* **writing:** the review page comments on passages, in place of notes (ADR 0567, C3) ([53286c3](https://github.com/ramsesoriginal/lorenzo/commit/53286c3b65e8845e1df8a9593e816e1405bec44b))
* **writing:** use a Scene again where it is wanted, with the text chosen (ADR 0552 N4) ([f5b2a7b](https://github.com/ramsesoriginal/lorenzo/commit/f5b2a7b4838974bd457779aac36c799efaf3589b))


### Bug Fixes

* CI for any kind on any entry ([263f407](https://github.com/ramsesoriginal/lorenzo/commit/263f407bf0506abafedf21746591c9b5baf08b24))
* **cli:** a library document keeps every kind an entry can carry ([881c767](https://github.com/ramsesoriginal/lorenzo/commit/881c767348657d2b9eed5b75dc99784513a80800))
* **cli:** bundle the parser with cross-references, and show one as its words or ?? (ADR 0568, X1) ([818942a](https://github.com/ramsesoriginal/lorenzo/commit/818942aeefcd6c24abf9537e5bca54a06207133f))

## 0.1.0 (2026-10-29)


### ⚠ BREAKING CHANGES

* **api:** connections, hubs and the links a Map derives from them (ADR 0363, 0364)
* **writing:** entity kind responses add scene_telling and Writing entry responses add scene, scene_telling and biography. Generated clients and exact accepted OpenAPI findings are updated together.
* **api:** the generic `kinds` responses can now carry the value `map`.
* **api:** the kinds an entry's responses carry can now include `location`.

### Features

* **api:** a stored picture fingerprint, SVG pictures and a Map's layers (ADR 0360, 0361) ([5c8f9ac](https://github.com/ramsesoriginal/lorenzo/commit/5c8f9ac649559a14f31a5f4fc367fbcbf3c75bf0))
* **api:** atomic batch placement writes and a Map's theme name (ADR 0351, 0352) ([8853de4](https://github.com/ramsesoriginal/lorenzo/commit/8853de4d5eb8e14b01e0762414cfbec591c0ec6e))
* **api:** connections, hubs and the links a Map derives from them (ADR 0363, 0364) ([d31b770](https://github.com/ramsesoriginal/lorenzo/commit/d31b77002046e108bdaf222d8ae2ead984b56347))
* **api:** grid systems, a Map's view and the hex rule (ADR 0354) ([1a6b866](https://github.com/ramsesoriginal/lorenzo/commit/1a6b8662538e2476991e0a0fbc223ec1ef8b8ba8))
* **api:** Locations, their part-of tree and the any-kind rule (ADR 0330, 0331) ([2f4aea2](https://github.com/ramsesoriginal/lorenzo/commit/2f4aea239d323a67455ca44d544556b23fdcfc88))
* **api:** Maps and their placements (ADR 0336 to 0338) ([7489338](https://github.com/ramsesoriginal/lorenzo/commit/7489338703d5bc74c175b6fff880d70951121bcf))
* **api:** periods with coordinates, per-year period summaries and a batch write ([aba5849](https://github.com/ramsesoriginal/lorenzo/commit/aba584900997843a6214c5ae8355573f9330334b))
* **api:** periods with coordinates, per-year period summaries and a batch write ([98d4358](https://github.com/ramsesoriginal/lorenzo/commit/98d43588c2c7be53398744d8aa3da641d316c3e0))
* **api:** periods with coordinates, per-year period summaries and a batch write ([e515ff8](https://github.com/ramsesoriginal/lorenzo/commit/e515ff88219e9c616ad54ed438ad3e8a4aac9fcb))
* **api:** placement and the player's whereabouts read (ADR 0333, 0334) ([def69c2](https://github.com/ramsesoriginal/lorenzo/commit/def69c25c373d816f07f63a0c814de6bde3ea0bf))
* **api:** the GM's address read and the Location lint (ADR 0335) ([3e40801](https://github.com/ramsesoriginal/lorenzo/commit/3e40801df058641e95f1d5193955fa5abce683c6))
* **calendars:** author clocks and explicit Event readings ([cc8fd76](https://github.com/ramsesoriginal/lorenzo/commit/cc8fd76bdc7b871dcf1f6b23c5a4e00b8b70eb3a))
* **calendars:** browse Events and manage participating beings ([4ec69c7](https://github.com/ramsesoriginal/lorenzo/commit/4ec69c7e8bb54df83b05a05fbc574c0a4918a27a))
* **calendars:** create groups from all Event participants ([1764cb8](https://github.com/ramsesoriginal/lorenzo/commit/1764cb8bc9483b0700c30c8f61fc733313f4d4de))
* **calendars:** link named entries and computed calendar dates ([5c54815](https://github.com/ramsesoriginal/lorenzo/commit/5c54815dae8035191985a96dadcfb1a83c08a047))
* **calendars:** record Event order and causal relationships ([fce69d4](https://github.com/ramsesoriginal/lorenzo/commit/fce69d49e72ec8efdac6bb42efe56aeb92416159))
* **calendars:** record Event order and causal relationships ([181c763](https://github.com/ramsesoriginal/lorenzo/commit/181c763c64ce3d2f6b266bc8902bf497a61fbf9f))
* **calendars:** record optional learning at Events ([55e6b1b](https://github.com/ramsesoriginal/lorenzo/commit/55e6b1b00bba255ca4d6b76332a5bd3ce374124c))
* **calendars:** record optional learning at Events ([11f1ec2](https://github.com/ramsesoriginal/lorenzo/commit/11f1ec20f047437dfa4aa27fe3ebce0bd835c337))
* **calendars:** share reader-scoped Event order ([1c79072](https://github.com/ramsesoriginal/lorenzo/commit/1c79072787c281f0f9c72256ca6daf7e2921cabc))
* **calendars:** share reader-scoped Event order ([b087172](https://github.com/ramsesoriginal/lorenzo/commit/b087172db6ed2f2192040dadc1cad0be793ad39b))
* **clocks:** add declared ratios and permitted conversion ([f47ed96](https://github.com/ramsesoriginal/lorenzo/commit/f47ed96a6c0c7493512ed9151811fea6e7237a03))
* **clocks:** declared ratios and reader-scoped conversion ([351787b](https://github.com/ramsesoriginal/lorenzo/commit/351787b86ae80513f892c233d150c4bc3b5a963e))
* Locations, Maps, connections, frames and optional dates (RFC 0048) ([5999e61](https://github.com/ramsesoriginal/lorenzo/commit/5999e61878ff62c68e75444ed24b0e8d8763275e))
* optional time on Locations, the date lens (RFC 0048 slice 14) ([a06397a](https://github.com/ramsesoriginal/lorenzo/commit/a06397a4932f1b4d0cfbc0a1aeae6126a1ac7e7d))
* **sessions:** a save draws again only the panels it changed ([58b2ed4](https://github.com/ramsesoriginal/lorenzo/commit/58b2ed4302c9318322257164f94e29b170e54243))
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
* **writing:** add edition-scoped review access and private notes ([472ea2d](https://github.com/ramsesoriginal/lorenzo/commit/472ea2d767dd027da8b30ac17e698bd29a511b4c))
* **writing:** compose books editions and nested chapters ([0c97dea](https://github.com/ramsesoriginal/lorenzo/commit/0c97dea8c1e2a8f2f387ed125c29a116b3796537))
* **writing:** extract outline elements into nested chapters ([f81efc0](https://github.com/ramsesoriginal/lorenzo/commit/f81efc0e89f3c50280f1b0188dc2ff0e381ffa47))
* **writing:** move manuscript entries atomically between outlines ([8f5c912](https://github.com/ramsesoriginal/lorenzo/commit/8f5c912384907b6baa5f7c6a95cc5143a30e7a02))
* **writing:** reuse scenes through independent tellings ([2a0c4cd](https://github.com/ramsesoriginal/lorenzo/commit/2a0c4cd88e5ff0ad86d45327b2df7cf6378b942a))
* **writing:** split saved prose at safe paragraph boundaries ([242de21](https://github.com/ramsesoriginal/lorenzo/commit/242de2175415b43fecd5fc61df8a1fc71632e7cb))


### Bug Fixes

* **api:** name the frame membership response so it keeps MembershipOut free ([0ccabdd](https://github.com/ramsesoriginal/lorenzo/commit/0ccabdd03ebc3184be4d00bf814adc95c8e30268))
* **api:** preserve private NPC group management and refresh contracts ([686e012](https://github.com/ramsesoriginal/lorenzo/commit/686e012158a1a7ba7ef6751423c02d752455d52e))
* **sessions:** preserve drafts while reviewing concurrent edits ([2430b39](https://github.com/ramsesoriginal/lorenzo/commit/2430b394c279ca9d05087c53f527c1674f990173))
* **writing:** run browser CI and refresh CLI response models ([625c37d](https://github.com/ramsesoriginal/lorenzo/commit/625c37d7e2b865ab387d42efbd785e54bf372eaa))


### Documentation

* **api,cli,loot-bot:** refresh READMEs against the code ([960f574](https://github.com/ramsesoriginal/lorenzo/commit/960f574809b4ea8668e90ce468003ab594addf4d))
* **cli:** repair the repo copy row of the commands table ([65dac4a](https://github.com/ramsesoriginal/lorenzo/commit/65dac4aaf761ad5513a8b2f8e36881abe8c82f16))
* **cli:** show the real order in the missing API URL hint ([da09bda](https://github.com/ramsesoriginal/lorenzo/commit/da09bda95a0d3803548f58ed5b345b8d21bbb103))
* **domain:** explain collaborative audiences and all-being groups ([2f8c17f](https://github.com/ramsesoriginal/lorenzo/commit/2f8c17f62199517719d9f6579c28496e27ef24d3))
* specify scoped Session sequence and play disclosure ([b62fac7](https://github.com/ramsesoriginal/lorenzo/commit/b62fac795209311b37af6066be956cfabbd57f95))
