# Changelog

## [1.1.0](https://github.com/ramsesoriginal/lorenzo/compare/api-client-v1.0.0...api-client-v1.1.0) (2026-12-12)


### Features

* **account-hub:** a campaign's Players and Links are real tables ([c2638d0](https://github.com/ramsesoriginal/lorenzo/commit/c2638d0368a657fae189f4061c9cb293b591b40e))
* **account-hub:** library cards count people, campaigns, repositories and updates ([8015caf](https://github.com/ramsesoriginal/lorenzo/commit/8015caf1e3d685d9160940e62b1afd07deff53a0))
* **api-client:** passage elements in the outline (ADR 0546 R1) ([4da39f6](https://github.com/ramsesoriginal/lorenzo/commit/4da39f66fc60b1bf62587b165d1f08ea2e09945a))
* **api-client:** passage making and returning routes (ADR 0546 R2) ([fee33dc](https://github.com/ramsesoriginal/lorenzo/commit/fee33dc49badaa1d714535c00a04a2c5e428070b))
* **api-client:** the bell and the library switcher in every app (UI-H H7) ([ec27db1](https://github.com/ramsesoriginal/lorenzo/commit/ec27db1cbecef8bcecbdb73f49256afeda75fde3))
* **api:** a knower's confidence ([ec4e92b](https://github.com/ramsesoriginal/lorenzo/commit/ec4e92baf595a4b65e2dc3bdf10ad4d09220f1c9))
* **api:** a library says which relationship type means membership (ADR 0533) ([2dd7ce4](https://github.com/ramsesoriginal/lorenzo/commit/2dd7ce43e41ed70ffb3b9e7c879772c45622875a))
* **api:** a look kept on each Edition (ADR 0553 L1) ([bd69719](https://github.com/ramsesoriginal/lorenzo/commit/bd697196e459c809078a12581ef5e3e30a0654a5))
* **api:** a Session names its starting period, so Home reads none per row (ADR 0534) ([e7b76da](https://github.com/ramsesoriginal/lorenzo/commit/e7b76dafee4bd35651c1a9757cc4f401025e3e6d))
* **api:** a structural undo refuses only when its own text changed ([bdf42ab](https://github.com/ramsesoriginal/lorenzo/commit/bdf42abce35e448246bee9a2472f65da6c187f5a)), closes [#1466](https://github.com/ramsesoriginal/lorenzo/issues/1466)
* **api:** a tenant-wide information list and epistemic filters ([35a87d9](https://github.com/ramsesoriginal/lorenzo/commit/35a87d92c5e538ad671c2cd50569b07f9c336f71))
* **api:** an entry read says the way up to its work ([a278adf](https://github.com/ramsesoriginal/lorenzo/commit/a278adffe6e5628eac5a3b6ebce082839384e2a3))
* **api:** information can say what kind of claim it is ([5b505e1](https://github.com/ramsesoriginal/lorenzo/commit/5b505e1c88b77ba2a7225ede06c33f449b943a7d))
* **api:** make a restricted passage and return it to the text (ADR 0546 R2) ([f88e669](https://github.com/ramsesoriginal/lorenzo/commit/f88e66988f847cd01d53fe2ae77be98ed2386b95))
* **api:** read the texts of a whole outline at once ([79896f5](https://github.com/ramsesoriginal/lorenzo/commit/79896f528f9850490554e4daf97523776d483c1d)), closes [#1465](https://github.com/ramsesoriginal/lorenzo/issues/1465)
* **api:** repository updates carry restricted passages (ADR 0546) ([57147b4](https://github.com/ramsesoriginal/lorenzo/commit/57147b440849182cb1a7ec8ecdcc0f31aee294ff))
* **api:** repository updates carry restricted passages (ADR 0546) ([67fa211](https://github.com/ramsesoriginal/lorenzo/commit/67fa211c0735e2a9f7a56540a7072878a0365711)), closes [#1513](https://github.com/ramsesoriginal/lorenzo/issues/1513)
* **api:** restricted passages in the model (ADR 0546 R1) ([b58a34a](https://github.com/ramsesoriginal/lorenzo/commit/b58a34a327a6e9c1d7d981003dedd8ef7f707321))
* **api:** verdicts and derivations between information rows ([d223f6e](https://github.com/ramsesoriginal/lorenzo/commit/d223f6e2888d3b9dda03723e09f221d6d543caa6))
* **sessions:** a Scene's page says where it is told in Writing ([6f90049](https://github.com/ramsesoriginal/lorenzo/commit/6f900494bf250b2e3a45960f01c950fbb7936963))
* **social:** verdicts and retellings in the Kind and certainty section ([3d3ee3c](https://github.com/ramsesoriginal/lorenzo/commit/3d3ee3cca5ed4f4b2791ce77f6b15cad64b556f9))
* **writing:** Home with Write a book, Continue first, and Shared with you below ([09145b7](https://github.com/ramsesoriginal/lorenzo/commit/09145b782e7b1527bceebc129834723deb732939))
* **writing:** named styles and looks in Word and Markdown, out and in ([b273144](https://github.com/ramsesoriginal/lorenzo/commit/b27314486370bb221b30cd2c795a32ccefedea8d))
* **writing:** Share in the head names and chooses the work's readers (ADR 0546 R3) ([7241692](https://github.com/ramsesoriginal/lorenzo/commit/72416924646eac53c80a7b448eec5dfd2fa8abca))
* **writing:** use a Scene again where it is wanted, with the text chosen (ADR 0552 N4) ([f5b2a7b](https://github.com/ramsesoriginal/lorenzo/commit/f5b2a7b4838974bd457779aac36c799efaf3589b))
* **writing:** Who can see this… makes passages and draws them in place (ADR 0546 R4) ([0fb6274](https://github.com/ramsesoriginal/lorenzo/commit/0fb62743c007e561973f1bb4b7aabc1da89aef5f))

## 1.0.0 (2026-10-29)


### ⚠ BREAKING CHANGES

* **api:** the via of an address step may now be frame, and a frame step carries an axis; accepted in openapi-breaking-accepted.txt.
* **api:** connections, hubs and the links a Map derives from them (ADR 0363, 0364)
* **writing:** entity kind responses add scene_telling and Writing entry responses add scene, scene_telling and biography. Generated clients and exact accepted OpenAPI findings are updated together.
* **api:** the generic `kinds` responses can now carry the value `map`.
* **api:** the kinds an entry's responses carry can now include `location`.

### Features

* **api:** a stored picture fingerprint, SVG pictures and a Map's layers (ADR 0360, 0361) ([5c8f9ac](https://github.com/ramsesoriginal/lorenzo/commit/5c8f9ac649559a14f31a5f4fc367fbcbf3c75bf0))
* **api:** atomic batch placement writes and a Map's theme name (ADR 0351, 0352) ([8853de4](https://github.com/ramsesoriginal/lorenzo/commit/8853de4d5eb8e14b01e0762414cfbec591c0ec6e))
* **api:** connections, hubs and the links a Map derives from them (ADR 0363, 0364) ([d31b770](https://github.com/ramsesoriginal/lorenzo/commit/d31b77002046e108bdaf222d8ae2ead984b56347))
* **api:** frames and axes, resolved along the GM address ([0892193](https://github.com/ramsesoriginal/lorenzo/commit/0892193e1c44c60c0f9231e0d2cd5f69fde52a23))
* **api:** grid systems, a Map's view and the hex rule (ADR 0354) ([1a6b866](https://github.com/ramsesoriginal/lorenzo/commit/1a6b8662538e2476991e0a0fbc223ec1ef8b8ba8))
* **api:** Location and Map preview templates (ADR 0350) ([5234b07](https://github.com/ramsesoriginal/lorenzo/commit/5234b07edfdc15087ee72fbad682095c1cf8a1cb))
* **api:** Locations, their part-of tree and the any-kind rule (ADR 0330, 0331) ([2f4aea2](https://github.com/ramsesoriginal/lorenzo/commit/2f4aea239d323a67455ca44d544556b23fdcfc88))
* **api:** Maps and their placements (ADR 0336 to 0338) ([7489338](https://github.com/ramsesoriginal/lorenzo/commit/7489338703d5bc74c175b6fff880d70951121bcf))
* **api:** periods with coordinates, per-year period summaries and a batch write ([aba5849](https://github.com/ramsesoriginal/lorenzo/commit/aba584900997843a6214c5ae8355573f9330334b))
* **api:** periods with coordinates, per-year period summaries and a batch write ([98d4358](https://github.com/ramsesoriginal/lorenzo/commit/98d43588c2c7be53398744d8aa3da641d316c3e0))
* **api:** periods with coordinates, per-year period summaries and a batch write ([e515ff8](https://github.com/ramsesoriginal/lorenzo/commit/e515ff88219e9c616ad54ed438ad3e8a4aac9fcb))
* **api:** placement and the player's whereabouts read (ADR 0333, 0334) ([def69c2](https://github.com/ramsesoriginal/lorenzo/commit/def69c25c373d816f07f63a0c814de6bde3ea0bf))
* **api:** the date lens on the Locations list ([32ed7f2](https://github.com/ramsesoriginal/lorenzo/commit/32ed7f2ad9db812cfc38bd9a33ce6c4e4c7e4e6a))
* **api:** the date lens on the Maps list ([849fcf6](https://github.com/ramsesoriginal/lorenzo/commit/849fcf68c196d32abd8359bfee21836a53e5cc39))
* **api:** the distance read, a bounded route search and release format 24 ([a45e90a](https://github.com/ramsesoriginal/lorenzo/commit/a45e90a3799745ead2a787ab736e4ee72ed390f6))
* **api:** the GM's address read and the Location lint (ADR 0335) ([3e40801](https://github.com/ramsesoriginal/lorenzo/commit/3e40801df058641e95f1d5193955fa5abce683c6))
* **calendars:** author clocks and explicit Event readings ([cc8fd76](https://github.com/ramsesoriginal/lorenzo/commit/cc8fd76bdc7b871dcf1f6b23c5a4e00b8b70eb3a))
* **calendars:** browse Events and manage participating beings ([4ec69c7](https://github.com/ramsesoriginal/lorenzo/commit/4ec69c7e8bb54df83b05a05fbc574c0a4918a27a))
* **calendars:** collaborate on Events and Facts by role and authorship ([fddf76b](https://github.com/ramsesoriginal/lorenzo/commit/fddf76b1a040f700f5e5eab0d65254fa5a6dec06))
* **calendars:** create group snapshots from all participating beings ([4275cb7](https://github.com/ramsesoriginal/lorenzo/commit/4275cb73242eb6fe4b8fb1020ad511c43a6d6f88))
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
* **writing:** add standalone manuscripts with autosave and recovery ([37fae07](https://github.com/ramsesoriginal/lorenzo/commit/37fae0704eaa479db1cd05443cb7defd7e44a02d))
* **writing:** compose books editions and nested chapters ([0c97dea](https://github.com/ramsesoriginal/lorenzo/commit/0c97dea8c1e2a8f2f387ed125c29a116b3796537))
* **writing:** extract outline elements into nested chapters ([f81efc0](https://github.com/ramsesoriginal/lorenzo/commit/f81efc0e89f3c50280f1b0188dc2ff0e381ffa47))
* **writing:** move manuscript entries atomically between outlines ([8f5c912](https://github.com/ramsesoriginal/lorenzo/commit/8f5c912384907b6baa5f7c6a95cc5143a30e7a02))
* **writing:** reuse scenes through independent tellings ([2a0c4cd](https://github.com/ramsesoriginal/lorenzo/commit/2a0c4cd88e5ff0ad86d45327b2df7cf6378b942a))
* **writing:** split saved prose at safe paragraph boundaries ([242de21](https://github.com/ramsesoriginal/lorenzo/commit/242de2175415b43fecd5fc61df8a1fc71632e7cb))


### Bug Fixes

* **api:** delete a tenant that holds Sessions ([080a07a](https://github.com/ramsesoriginal/lorenzo/commit/080a07a06cf6fc4b598a1a4fb097befc8401b85c))
* **api:** name the frame membership response so it keeps MembershipOut free ([0ccabdd](https://github.com/ramsesoriginal/lorenzo/commit/0ccabdd03ebc3184be4d00bf814adc95c8e30268))
* **sessions:** preserve drafts while reviewing concurrent edits ([2430b39](https://github.com/ramsesoriginal/lorenzo/commit/2430b394c279ca9d05087c53f527c1674f990173))
