# Changelog

## [2.0.0](https://github.com/ramsesoriginal/lorenzo/compare/writing-v1.0.0...writing-v2.0.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **api:** the review read no longer has `notes`, and PUT /writing/reviews/{edition_id}/notes/{note_id} is gone: notes are read and written through the comment routes. Writing's review page uses them.

### Features

* **api,writing:** alternatives in export, import, restructuring and Keep only this one (ADR 0566 A2) ([d44b2d0](https://github.com/ramsesoriginal/lorenzo/commit/d44b2d0f48cacb4d30c4831139ec4aa527a8cd3e))
* **api,writing:** alternatives in Writing: counter, switching, Use this one, Add an alternative (ADR 0566 A3) ([e0bdd9a](https://github.com/ramsesoriginal/lorenzo/commit/e0bdd9ae85f26d666708e54b2944e21db81e1c5c))
* **api:** comments on a passage, in threads (ADR 0567, C1) ([13f7dd3](https://github.com/ramsesoriginal/lorenzo/commit/13f7dd34251542f660dcd401d7ed54e1c80ff5ef))
* **api:** newspaper slots and the Newspaper look (ADR 0544 N1) ([1d54a4b](https://github.com/ramsesoriginal/lorenzo/commit/1d54a4bb3372fef35e17c148eae27c6b2abf6ea8)), refs [#1595](https://github.com/ramsesoriginal/lorenzo/issues/1595)
* **api:** repository updates carry restricted passages (ADR 0546) ([57147b4](https://github.com/ramsesoriginal/lorenzo/commit/57147b440849182cb1a7ec8ecdcc0f31aee294ff))
* **api:** repository updates carry restricted passages (ADR 0546) ([67fa211](https://github.com/ramsesoriginal/lorenzo/commit/67fa211c0735e2a9f7a56540a7072878a0365711)), refs [#1513](https://github.com/ramsesoriginal/lorenzo/issues/1513)
* **writing:** a byline chip in Write, the byline in Read, "Wrote" on the card (ADR 0564 B2) ([9903e15](https://github.com/ramsesoriginal/lorenzo/commit/9903e15106ab34ca08c2a7b879b0e04685cb2246)), refs [#1588](https://github.com/ramsesoriginal/lorenzo/issues/1588)
* **writing:** a folder of folders imports as nested Chapters, with front matter (ADR 0565, I3) ([7cc314c](https://github.com/ramsesoriginal/lorenzo/commit/7cc314c5d120a04d3ac8219dee648774da075351))
* **writing:** a move shows at once, and the server follows ([5789fc8](https://github.com/ramsesoriginal/lorenzo/commit/5789fc84d3dabcc54d4095d3449cf3bf10b02f1d))
* **writing:** an issue's number and in-world date (ADR 0545 D2) ([62952d8](https://github.com/ramsesoriginal/lorenzo/commit/62952d806780a7e8118a1d91d4accc3885e9d97d)), refs [#1603](https://github.com/ramsesoriginal/lorenzo/issues/1603)
* **writing:** bylines in Word, Markdown and the ZIP manifest (ADR 0564 B3) ([bb0ca7f](https://github.com/ramsesoriginal/lorenzo/commit/bb0ca7f7ebaa9e686f04bf2ba193531da9487c6c)), refs [#1589](https://github.com/ramsesoriginal/lorenzo/issues/1589)
* **writing:** comments on a passage in Write (ADR 0567, C2) ([f5578df](https://github.com/ramsesoriginal/lorenzo/commit/f5578df6cb14fa3a98a87b4348266759a4786142))
* **writing:** cross-references to a part, written, drawn and exported (ADR 0568, X2) ([0932772](https://github.com/ramsesoriginal/lorenzo/commit/093277262eec7e81c988c07af10e48f8732eece7))
* **writing:** cross-references to a part, written, drawn and exported (ADR 0568, X2) ([5db9839](https://github.com/ramsesoriginal/lorenzo/commit/5db983957e487a1dcb13887a0d11afada5618350))
* **writing:** import a Writing archive on Home, or an Edition into a Book (ADR 0565, I2) ([fecd2bb](https://github.com/ramsesoriginal/lorenzo/commit/fecd2bbfd0d60c4c07e7868e31d640ee3b4e9330))
* **writing:** looks in Read and print, chosen in a Look sheet ([a9bd6fa](https://github.com/ramsesoriginal/lorenzo/commit/a9bd6fa78c6644ae716b497cb30db77cca23221e)), refs [#1541](https://github.com/ramsesoriginal/lorenzo/issues/1541)
* **writing:** named styles and looks in Word and Markdown, out and in ([b273144](https://github.com/ramsesoriginal/lorenzo/commit/b27314486370bb221b30cd2c795a32ccefedea8d))
* **writing:** named styles and looks in Word and Markdown, out and in ([83e3e4a](https://github.com/ramsesoriginal/lorenzo/commit/83e3e4a654d773add123580322a282552478fa0d)), refs [#1543](https://github.com/ramsesoriginal/lorenzo/issues/1543)
* **writing:** named styles, chosen from the grip and drawn in Read ([1905b1c](https://github.com/ramsesoriginal/lorenzo/commit/1905b1ce56e771fd972d56016aba95417f719e46)), refs [#1542](https://github.com/ramsesoriginal/lorenzo/issues/1542)
* **writing:** newspaper slots in Word, and the export dialog says so (ADR 0544 N3) ([d3e51a4](https://github.com/ramsesoriginal/lorenzo/commit/d3e51a436f27696905d5285a3809aec3a40293fc)), refs [#1597](https://github.com/ramsesoriginal/lorenzo/issues/1597)
* **writing:** Reading as, in Read's head (ADR 0569, R2) ([3b800f0](https://github.com/ramsesoriginal/lorenzo/commit/3b800f047d16287df237051c255514289f156b69))
* **writing:** Reading as, in Read's head: a reader's copy with its gaps (ADR 0569, R2) ([4f7d6c6](https://github.com/ramsesoriginal/lorenzo/commit/4f7d6c67091f29d5ece906f993ae51867b3894aa))
* **writing:** remove an alternative, or keep only one (ADR 0566 A4) ([3da8a5e](https://github.com/ramsesoriginal/lorenzo/commit/3da8a5e76861167f3ed88576e4440d5358c713c9))
* **writing:** remove an alternative, or keep only one (ADR 0566 A4) ([f3215d7](https://github.com/ramsesoriginal/lorenzo/commit/f3215d7726a089421073b9aea01f3df457d3759a))
* **writing:** the issue's dateline in Word, Markdown and print (ADR 0545 D3) ([0ceacf1](https://github.com/ramsesoriginal/lorenzo/commit/0ceacf1fc77efb701d5cd7f12fb12c011d96dd1f)), refs [#1604](https://github.com/ramsesoriginal/lorenzo/issues/1604)
* **writing:** the Newspaper look and a piece's slot on the page (ADR 0544 N2) ([74b8771](https://github.com/ramsesoriginal/lorenzo/commit/74b87717a7596c370c6d52283a655c5eadf3686f)), refs [#1596](https://github.com/ramsesoriginal/lorenzo/issues/1596)
* **writing:** the review page comments on passages, in place of notes (ADR 0567, C3) ([53286c3](https://github.com/ramsesoriginal/lorenzo/commit/53286c3b65e8845e1df8a9593e816e1405bec44b))
* **writing:** the review page comments on passages, in place of notes (ADR 0567, C3) ([7ce55bf](https://github.com/ramsesoriginal/lorenzo/commit/7ce55bfd61399e6ef511510a51156a72db5af5ba))
* **writing:** use a Scene again where it is wanted, with the text chosen (ADR 0552 N4) ([f5b2a7b](https://github.com/ramsesoriginal/lorenzo/commit/f5b2a7b4838974bd457779aac36c799efaf3589b))
* **writing:** use a Scene again where it is wanted, with the text chosen (ADR 0552 N4) ([d331f16](https://github.com/ramsesoriginal/lorenzo/commit/d331f16f67ca6bfc740c7b91f488209c99db4f0e))


### Bug Fixes

* **api,writing,legal:** A3's type check, class clash and stored key (ADR 0566 A3) ([d91e6ec](https://github.com/ramsesoriginal/lorenzo/commit/d91e6ec6a98370645ceadac8b3b497d0fa7dd504))
* **lorenzoscript-semilive-editor:** a drag out of the open paragraph keeps focus in the text ([72a96cf](https://github.com/ramsesoriginal/lorenzo/commit/72a96cfda9ef274804b0759af53f5c9e86609a3b))
* **writing:** a draw superseded while it waits doesn't draw the page again ([117e2c2](https://github.com/ramsesoriginal/lorenzo/commit/117e2c212563a9f31b23e3d52404ef72b1098c72))
* **writing:** a selection across paragraphs is typed over and deleted as one ([eaebc1e](https://github.com/ramsesoriginal/lorenzo/commit/eaebc1eddc2e35d0126cf5ad43874e18e0cdb446))
* **writing:** an in-world document's notes are counted once, with its text ([ec78584](https://github.com/ramsesoriginal/lorenzo/commit/ec785845c011a101df8881ece0e776746008b3b0))
* **writing:** Export stays open when the part is drawn again (ADR 0556) ([5b704d5](https://github.com/ramsesoriginal/lorenzo/commit/5b704d5d549a63f45621e3b022f6ffd45a4663b7))
* **writing:** file an entry of several kinds under each of its shelf filters ([822c2f7](https://github.com/ramsesoriginal/lorenzo/commit/822c2f7d94cf886f04c5a955b4ef169164253118))
* **writing:** Home keeps the library or repository being written in ([38662f3](https://github.com/ramsesoriginal/lorenzo/commit/38662f39e893e489903b35e8ac45b0a97f785d67))
* **writing:** Home keeps the library or repository being written in ([814bd1f](https://github.com/ramsesoriginal/lorenzo/commit/814bd1f47ac6838a13ca5e3d303c59147e4792c6))
* **writing:** keep Details open when the part is drawn again ([d534140](https://github.com/ramsesoriginal/lorenzo/commit/d534140b98bce2722ff991099431200729214c60))
* **writing:** keep Details open when the part is drawn again ([e7bb0bc](https://github.com/ramsesoriginal/lorenzo/commit/e7bb0bcbc06833220df4f61cd554e98b67bed23d))
* **writing:** list the new-issue message's browser storage, and link ADR 0545 ([f832a68](https://github.com/ramsesoriginal/lorenzo/commit/f832a68fcc36fc25a651526ffdfca329dce1be27))
* **writing:** offer a work's parts after [[# typed before the rail has read them ([90b925a](https://github.com/ramsesoriginal/lorenzo/commit/90b925a57357a3d70fa357a924978e4b9c84ca7b))
* **writing:** say a new look once it is kept, before Read is drawn again for it ([042572b](https://github.com/ramsesoriginal/lorenzo/commit/042572b24bef5d795e33d3b509a3e0d45fbdad60))
* **writing:** Share says the readers saved at once, and slow saves have the time they need ([dd70c7c](https://github.com/ramsesoriginal/lorenzo/commit/dd70c7cc0aa4054b91af431ab8580cffb0e1fc15))
* **writing:** the ⋯ menu waits for the rail before saying what a chapter offers ([264372e](https://github.com/ramsesoriginal/lorenzo/commit/264372e4751d962d0a2b044a8f4f95f46a987055))
* **writing:** the word count leaves out Tome's margin copies of notes ([ccea9bb](https://github.com/ramsesoriginal/lorenzo/commit/ccea9bb393236e92173520625f0a960ae36be784))


### Performance Improvements

* **writing:** a part opened before shows at once ([0fcb05e](https://github.com/ramsesoriginal/lorenzo/commit/0fcb05e0518b0f11a6acf56588ad5839798b0c75))
* **writing:** a part's reads start together ([621915c](https://github.com/ramsesoriginal/lorenzo/commit/621915cf344969a8a19e171ff746ca38cf7025e5))

## 1.0.0 (2026-10-29)


### ⚠ BREAKING CHANGES

* **writing:** entity kind responses add scene_telling and Writing entry responses add scene, scene_telling and biography. Generated clients and exact accepted OpenAPI findings are updated together.

### Features

* **sessions:** connect reusable Scenes and Session world references ([0969e58](https://github.com/ramsesoriginal/lorenzo/commit/0969e5858bb7e6264e57b5d37667c024cfc55b63))
* **writing:** add edition-scoped review access and private notes ([472ea2d](https://github.com/ramsesoriginal/lorenzo/commit/472ea2d767dd027da8b30ac17e698bd29a511b4c))
* **writing:** add standalone manuscripts with autosave and recovery ([37fae07](https://github.com/ramsesoriginal/lorenzo/commit/37fae0704eaa479db1cd05443cb7defd7e44a02d))
* **writing:** compose books editions and nested chapters ([0c97dea](https://github.com/ramsesoriginal/lorenzo/commit/0c97dea8c1e2a8f2f387ed125c29a116b3796537))
* **writing:** extract outline elements into nested chapters ([f81efc0](https://github.com/ramsesoriginal/lorenzo/commit/f81efc0e89f3c50280f1b0188dc2ff0e381ffa47))
* **writing:** move manuscript entries atomically between outlines ([8f5c912](https://github.com/ramsesoriginal/lorenzo/commit/8f5c912384907b6baa5f7c6a95cc5143a30e7a02))
* **writing:** reuse scenes through independent tellings ([2a0c4cd](https://github.com/ramsesoriginal/lorenzo/commit/2a0c4cd88e5ff0ad86d45327b2df7cf6378b942a))
* **writing:** split manuscripts between complete syntax blocks ([c6c613a](https://github.com/ramsesoriginal/lorenzo/commit/c6c613a43b56da8e8b00e75fed166b27742d5266))
* **writing:** split saved prose at safe paragraph boundaries ([242de21](https://github.com/ramsesoriginal/lorenzo/commit/242de2175415b43fecd5fc61df8a1fc71632e7cb))


### Bug Fixes

* **sessions:** preserve drafts while reviewing concurrent edits ([2430b39](https://github.com/ramsesoriginal/lorenzo/commit/2430b394c279ca9d05087c53f527c1674f990173))
