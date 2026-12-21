## [5.22.0-warn-on-v2-shapes.1](https://github.com/doc-detective/doc-detective/compare/v5.21.0...v5.22.0-warn-on-v2-shapes.1) (2026-12-21)

### Features

* warn once per run when a spec or config uses a v2 shape ([0852674](https://github.com/doc-detective/doc-detective/commit/08526745d00199ce7e5a69eeedf3a3b90f4fcf09)), closes [#887](https://github.com/doc-detective/doc-detective/issues/887)

### Bug Fixes

* **validate:** warn for v2 includeSteps tests, at the run's own log level ([ad112aa](https://github.com/doc-detective/doc-detective/commit/ad112aabbc51115a921410a7bc637933273a5f70))

## [5.21.0](https://github.com/doc-detective/doc-detective/compare/v5.20.0...v5.21.0) (2026-12-20)

### Features

* **record:** captions and voiceover from the docs' prose ([#1292](https://github.com/doc-detective/doc-detective/issues/1292)) ([3cd050b](https://github.com/doc-detective/doc-detective/commit/3cd050b27a3f8913a588eb9e9357ba67796d51e3))
* **results:** name the files a run wrote in `files` ([13d9a04](https://github.com/doc-detective/doc-detective/commit/13d9a047794d374c6a3ff80062232803dd36f718))

### Bug Fixes

* **results:** keep --json output when a file reporter fails ([cc16cc7](https://github.com/doc-detective/doc-detective/commit/cc16cc763151f567d9128ffe142f2c47d20f0f72))
* **results:** match --output to a reporter's file on disk, and name a failed write ([1959b71](https://github.com/doc-detective/doc-detective/commit/1959b71d69ed22c697955d892d5a9bfe5fcb7588))
* **results:** name only files that exist, masked, in `files` ([53cf14a](https://github.com/doc-detective/doc-detective/commit/53cf14a7d6f309f1e95a2edf993a617fc0e53696))

## [5.20.0](https://github.com/doc-detective/doc-detective/compare/v5.19.0...v5.20.0) (2026-12-17)

### Features

* **widget:** run on pages that block unsafe-eval ([03b3432](https://github.com/doc-detective/doc-detective/commit/03b3432192383969bb5e676f6ef933c98cf2b239))

### Bug Fixes

* **httpRequest:** check OpenAPI 3.1 schema keywords ([710fae7](https://github.com/doc-detective/doc-detective/commit/710fae7b3e7728e176a749128f133615974c257e))
* **httpRequest:** keep an empty variable from choosing where a request goes ([62ddf5f](https://github.com/doc-detective/doc-detective/commit/62ddf5fed532367fbe6aa9322d605a507b378393))
* **httpRequest:** keep the schema checker right on large and unusual schemas ([05ad871](https://github.com/doc-detective/doc-detective/commit/05ad871542aa1c7824de7f113aad5eddaae3ce5b))
* **httpRequest:** name the nested schema that failed, and fill its branch ([cda4619](https://github.com/doc-detective/doc-detective/commit/cda461981adb650ee67b8588419214398a84acea))
* **httpRequest:** report extra fields in arrays with allowAdditionalFields: false ([581267a](https://github.com/doc-detective/doc-detective/commit/581267a00d3e0eb041711d9f407b870c2bb5f5fc))
* **httpRequest:** say when a schema check has no body to check ([eb24172](https://github.com/doc-detective/doc-detective/commit/eb24172bd748e9634e6f84fbdad11b8d33ddd0f7))
* **httpRequest:** send an empty variable as empty text ([ba7fc2a](https://github.com/doc-detective/doc-detective/commit/ba7fc2a6acc5544187682012ea5af55f5c22e200))
* **httpRequest:** show and keep the real destination when a variable is empty ([404d521](https://github.com/doc-detective/doc-detective/commit/404d521cc9c5e521ee118337a8c37385a897caf2))
* **openapi:** fill server variables, and resolve a relative server with no origin ([e5311cc](https://github.com/doc-detective/doc-detective/commit/e5311cc13124a3896adfebb567e0a1b3d1db3432))
* **openapi:** keep an unused path parameter's server value to its own operation ([47a56b8](https://github.com/doc-detective/doc-detective/commit/47a56b82beb313b9b926e660379d5625f00d5f43))
* **openapi:** mock a response for a ./ or / server in a local description ([413d924](https://github.com/doc-detective/doc-detective/commit/413d9247814c53570326e8a464f0ed811940a5dc))
* **openapi:** mock a response whatever the description's relative server looks like ([8e817d6](https://github.com/doc-detective/doc-detective/commit/8e817d650870183344b8eabb2f51becb95b8d9b9))
* **routing:** read current variables when a context retries or goToTest revisits ([79642cc](https://github.com/doc-detective/doc-detective/commit/79642cc1d87a94a8437a4ef911d319e3855a88d7))
* **runner:** don't restart Appium during teardown ([70553b7](https://github.com/doc-detective/doc-detective/commit/70553b7e3f837f17b6c24cfb021f3e0503d5fe84))
* **runner:** keep Appium's home when a start is retried ([bef1e07](https://github.com/doc-detective/doc-detective/commit/bef1e0753a7fe382131026d9cf79b523c74c6449))
* **runner:** recover when Appium fails to start ([3681f52](https://github.com/doc-detective/doc-detective/commit/3681f52753b1d1f38b8ae66eae32ff27af29dcdb))
* **widget:** keep substituted values out of the browser console ([49da8df](https://github.com/doc-detective/doc-detective/commit/49da8df5ba1558122d7695dca8d0aa2877dd992a))
* **widget:** make a `{{...}}` condition the widget can't run false ([c14182a](https://github.com/doc-detective/doc-detective/commit/c14182aa1051b533e4a0dd94d89a8eae58ce6171))
* **widget:** say what kind of problem an expression hit ([7525be2](https://github.com/doc-detective/doc-detective/commit/7525be2991704f66a7760912fca3963d59bdbc07))

## [5.19.0](https://github.com/doc-detective/doc-detective/compare/v5.18.0...v5.19.0) (2026-12-17)

### Features

* **core:** add runSpec, the portable step loop ([499ec95](https://github.com/doc-detective/doc-detective/commit/499ec95bc6410f37ede9017e5b9a226a0f90fabd))
* **core:** run Arazzo documents as specs ([510b493](https://github.com/doc-detective/doc-detective/commit/510b4930fb85e2b72de12edfbdc175813648ca96))
* **core:** share the CLI's step loop with the portable runSpec ([7ec4e89](https://github.com/doc-detective/doc-detective/commit/7ec4e89dc6001f7427c26feef6fe0e9e94b9abf2))
* **inspect:** mark inspect and the browser widget as previews ([daa9a5d](https://github.com/doc-detective/doc-detective/commit/daa9a5d5f7ed144f3815f8dfdc80f76194876bb7))
* **inspect:** open Arazzo documents, and resolve openApi steps ([b8f2ab0](https://github.com/doc-detective/doc-detective/commit/b8f2ab0e567918fd6af2b80cba25938c749070ee))
* **portable:** load Arazzo documents through loadSpec, and run them with runSpec ([46ee9f8](https://github.com/doc-detective/doc-detective/commit/46ee9f89ed0e23159df97280e69bbc8a6bf99050))
* **widget:** add a fetch-based browser host ([372b69b](https://github.com/doc-detective/doc-detective/commit/372b69b88f75f2e35a4d3a65afa03a3a82365d1a))
* **widget:** add the <doc-detective-run> element ([0de9712](https://github.com/doc-detective/doc-detective/commit/0de9712662e337df7783ff9d2923d65ee599b96c))
* **widget:** collect input variables, mask secrets, and copy as curl ([682f088](https://github.com/doc-detective/doc-detective/commit/682f088408c5773e1f8e73aab470a9b332eb400c))
* **widget:** run Arazzo documents with a workflow attribute ([9e6ca6f](https://github.com/doc-detective/doc-detective/commit/9e6ca6f7db2ba8c1858b271fb0fea1e8da0448fe))
* **widget:** run OpenAPI-backed httpRequest steps in the browser ([6675f3b](https://github.com/doc-detective/doc-detective/commit/6675f3b873ce10a92b84e01796fea23c9caecdac))
* **widget:** show retries, visits, and guard-skipped tests ([e260547](https://github.com/doc-detective/doc-detective/commit/e260547faac38261b4a8a663b5c36005e87f2227))

### Bug Fixes

* **arazzo:** escape `/` in a regex success criterion ([e560d90](https://github.com/doc-detective/doc-detective/commit/e560d90897ba14ab745329decca4d25d8522562b))
* **arazzo:** give a run's input defaults back when it settles, and refuse repeated step IDs ([acd0c74](https://github.com/doc-detective/doc-detective/commit/acd0c741a0598481ea9680537fcfa25d1048c49e))
* **arazzo:** guard replacements, pointers, names, and dependent order ([5c14d58](https://github.com/doc-detective/doc-detective/commit/5c14d584ac5405005b2f8a5983375096f7ab645b))
* **arazzo:** name the workflow that closes a dependsOn cycle ([72a8eba](https://github.com/doc-detective/doc-detective/commit/72a8eba38018ca4529ee2fded5fd98425995e253))
* **arazzo:** name what's malformed in a document ([ecb67ea](https://github.com/doc-detective/doc-detective/commit/ecb67ea92a14694054aad8a6f653dfda49a48dd2))
* **arazzo:** refuse an input and an output that become one variable ([a1cafde](https://github.com/doc-detective/doc-detective/commit/a1cafde459cce5712e9d2d334ab4dff7138799c4))
* **arazzo:** resolve descriptions, defaults, and servers as the run does ([011c1ba](https://github.com/doc-detective/doc-detective/commit/011c1bab54cd2d0954f7068a4089e33eb42391fa))
* **cli:** honor a --no- flag given after a command ([ef1c6e2](https://github.com/doc-detective/doc-detective/commit/ef1c6e26c5b027c6ae27bb5ae06850bea1bd7d54))
* correct what a whole-PR review found ([d3c65e8](https://github.com/doc-detective/doc-detective/commit/d3c65e864ffec299abf24a184d86e047269cd18c))
* give each context its own steps, and close gaps in the review fixes ([d28ade3](https://github.com/doc-detective/doc-detective/commit/d28ade30aafcb34553d8463d12865a335cdbbd34))
* **goTo:** keep the page's fetch working while goTo waits ([8aedbef](https://github.com/doc-detective/doc-detective/commit/8aedbef5fd4363f38f23b7917fb536734df71127))
* **openapi:** accept bodiless responses, recursive schemas, and redirects ([5d07bae](https://github.com/doc-detective/doc-detective/commit/5d07bae224043ac6d3bf0f877175cfd76974e82e))
* **portable:** fail the step when its OpenAPI description or variables can't be read ([31b1a62](https://github.com/doc-detective/doc-detective/commit/31b1a62b66733efe8035e552ac2fffc9d8524cf9))
* **portable:** handle trailing backslashes, YAML cycles, and literal $ in paths ([f284377](https://github.com/doc-detective/doc-detective/commit/f284377979cc26fe76826446afc40e729996f629))
* **portable:** harden the shared HTTP, wait, TOTP, and masking paths ([fafd1bf](https://github.com/doc-detective/doc-detective/commit/fafd1bf6ed9923fd9b4c103ce004a579ffe08b1e))
* **portable:** keep an empty request body, and redact each URL in a list ([b86b822](https://github.com/doc-detective/doc-detective/commit/b86b82212c3ce7a6db3e36ddedfba2264b444294))
* **portable:** keep an empty text example, and read Content-Type in any case ([037307a](https://github.com/doc-detective/doc-detective/commit/037307ac9f8134ceedb03927eafb277d259ad67b))
* **portable:** keep an escaped quote inside a quoted dotenv value ([48ca2e4](https://github.com/doc-detective/doc-detective/commit/48ca2e481f676cc28abe774a9139a7c3ade628bb))
* **portable:** keep the TypeError for an operation with no responses ([1f11550](https://github.com/doc-detective/doc-detective/commit/1f115507d87d2ff12317e4baaae127f8fe3bef34))
* **portable:** mask numeric secrets in bodies, and tighten widget forms and blank fields ([0f1204f](https://github.com/doc-detective/doc-detective/commit/0f1204f8c49f340de5edbe61adb2c03f96116ec8))
* **portable:** name the abort as why steps skip after a stopped retry ([99cb388](https://github.com/doc-detective/doc-detective/commit/99cb3884a6cb97181fe483e8c99af89d543b9b79))
* **portable:** redact URLs in OpenAPI load errors, and keep an empty response body ([db8a251](https://github.com/doc-detective/doc-detective/commit/db8a251cb59db12cfb96259fa1a8140b59ae72d8))
* **portable:** resolve a redirected $ref document's refs where it ended ([b9b4212](https://github.com/doc-detective/doc-detective/commit/b9b4212224cb4ba25ea89b9540edcad9afde86e0))
* **portable:** send nothing once stopped, and check the schema for the media type ([087687d](https://github.com/doc-detective/doc-detective/commit/087687d420e08d5ee93804e7f9b7e7fefff5d726))
* **portable:** serialize runs, refuse before/after, and honor aborts ([47e1603](https://github.com/doc-detective/doc-detective/commit/47e16038d4926ad0f7ebeb5e09c60108cafca596))
* **portable:** skip `runOn` tests, refuse v2 specs, and free the queue on abort ([7065efb](https://github.com/doc-detective/doc-detective/commit/7065efb52781999b65fcf815afce28a1a3bf6d10))
* **routing:** read a variable's current value each time a step runs again ([76232e3](https://github.com/doc-detective/doc-detective/commit/76232e335343bdf51b7804659d70ff078f0f1193))
* **widget:** check an unknown Arazzo workflow without translating ([8850612](https://github.com/doc-detective/doc-detective/commit/8850612981a1f2e591f8a3bbe779f138bbe30066))
* **widget:** confirm a step whose whole request is a variable ([fa69e22](https://github.com/doc-detective/doc-detective/commit/fa69e22aee4d914faf10edc1be1a385ddb8ba172))
* **widget:** confirm writes in a modal dialog that traps focus ([e52eff2](https://github.com/doc-detective/doc-detective/commit/e52eff281a4895ce8d034f617bfe820e4697d9e9))
* **widget:** confirm writes inside the widget instead of a native dialog ([f8296f3](https://github.com/doc-detective/doc-detective/commit/f8296f388971f3b7105870cdd224c6d8549090cf))
* **widget:** encode bodies as the CLI does, and don't run with a blank field ([e569ccc](https://github.com/doc-detective/doc-detective/commit/e569cccf4435db94e6bd5e29a894d4459a40de50))
* **widget:** give the intended error when run() comes before attachment ([cc569f1](https://github.com/doc-detective/doc-detective/commit/cc569f1a37387b2d66577d56dcf7eaef11a235b5))
* **widget:** keep every secret a run held out of rows, curl, and run()'s report ([765650f](https://github.com/doc-detective/doc-detective/commit/765650f1b03fff835c0bf5e23369ff9dc1ebb239))
* **widget:** let a site bundle doc-detective/widget ([3a27ba7](https://github.com/doc-detective/doc-detective/commit/3a27ba7232b6d316a6c559eabe3494f1d6e9f27b))
* **widget:** mask a number that holds a secret ([4a0b199](https://github.com/doc-detective/doc-detective/commit/4a0b1992a6449a5554ec444c59d05e9d1971b378))
* **widget:** mask each run's secrets and exports, and confirm OpenAPI writes ([4e57118](https://github.com/doc-detective/doc-detective/commit/4e5711829ef4f8efb2cb6d2ffea46aaafe460ca7))
* **widget:** mask rows again when a later step shows a value is secret, and name a blocked policy ([b44341a](https://github.com/doc-detective/doc-detective/commit/b44341aca24bf3cd3a663852d50840adf553f21b))
* **widget:** match secret variable names by whole word ([3a55e00](https://github.com/doc-detective/doc-detective/commit/3a55e00e7c8ff2bfd13b86da28cf2a573bccfa65))
* **widget:** prefix SKIPPED reasons, ask for guard inputs, and link readers ([afd9114](https://github.com/doc-detective/doc-detective/commit/afd9114241fe576aa0e5d974c809eff58e1a177f))
* **widget:** read a YAML spec by Content-Type, and guard the confirm box's anchor ([c305061](https://github.com/doc-detective/doc-detective/commit/c305061df31cf532d6df489680407756f03d049e))
* **widget:** run with the OpenAPI descriptions the confirmation checked ([8001ebb](https://github.com/doc-detective/doc-detective/commit/8001ebb61ede087440d31ae41d00b6821e3c1d3e))
* **widget:** run with the same input snapshot the confirmation showed ([22e8d1e](https://github.com/doc-detective/doc-detective/commit/22e8d1efaaea2698ff2ea2b0e7e67e6db2f0e504))
* **widget:** say when Copy as curl couldn't copy ([2c0f996](https://github.com/doc-detective/doc-detective/commit/2c0f9965191a39817ae5637c512d91a90d6c95bc))
* **widget:** send no body on GET or HEAD from the browser host ([0081a56](https://github.com/doc-detective/doc-detective/commit/0081a56e382b447981d2cc7842b3f2015489f4f5))
* **widget:** show the reader's values in the write confirmation ([f1f7f9b](https://github.com/doc-detective/doc-detective/commit/f1f7f9bc52a7a737ef82a63bb291715bcd9cfd16))
* **widget:** word new messages in the house style ([14dee23](https://github.com/doc-detective/doc-detective/commit/14dee23f396eed19e139b624260a04850fef8713))

## [5.18.0](https://github.com/doc-detective/doc-detective/compare/v5.17.1...v5.18.0) (2026-12-16)

### Features

* **affected:** run uncited specs on every change ([227e069](https://github.com/doc-detective/doc-detective/commit/227e0693cc1246a64f830c56db4925614ca35828))
* point out tests without citations in --changed runs and audit ([41c052f](https://github.com/doc-detective/doc-detective/commit/41c052fd973275545fc843e9b17b8383479b2cc8))
* run only affected tests with --changed and --related ([1c3ced5](https://github.com/doc-detective/doc-detective/commit/1c3ced593ce60297fef84d05a69c88b0e4580b64))

### Bug Fixes

* **affected:** close the gaps where a change could skip its spec ([2a25344](https://github.com/doc-detective/doc-detective/commit/2a25344d42ef56cf90c7f98b1d734132471f0035))
* **affected:** close the remaining ways a citation or description could be missed ([93f9f3a](https://github.com/doc-detective/doc-detective/commit/93f9f3a56563389ea5fdce6aad9bf1dd619f1b88))
* **affected:** count citation and config files inside a changed submodule ([3c08ab5](https://github.com/doc-detective/doc-detective/commit/3c08ab5cce9c49f51e0727610f75f8798febb704))
* **affected:** count deleted setup files, submodules, and unreadable bases ([e33b17c](https://github.com/doc-detective/doc-detective/commit/e33b17c0e271316f3bf79d87410eb8f68faa981f))
* **affected:** cover uncited pages, $ref files, and unnamed captures ([e6b2341](https://github.com/doc-detective/doc-detective/commit/e6b23412b54e4f8c5f0a41ecdf266f6a21792358))
* **affected:** keep moved replacements' old lines and match localhost subdomains with ports ([4f965bd](https://github.com/doc-detective/doc-detective/commit/4f965bd7779306375d7af859a09683a03a11bdac))
* **affected:** match checkFile extglobs and outputDir-relative state files ([bd9db07](https://github.com/doc-detective/doc-detective/commit/bd9db07408568786aaf31b19648e53528ddbecbf))
* **affected:** match the whole file for a citation with no hash ([89dd4fd](https://github.com/doc-detective/doc-detective/commit/89dd4fd041e7594b2fcf11fafb09e55a5d89333b))
* **affected:** pass the cited source to manni cite add as a positional argument ([a33b685](https://github.com/doc-detective/doc-detective/commit/a33b6854387df65ff01cb3be81c661d9069baab1))
* **affected:** track elementImage files and a deleted project .env ([18eeb0f](https://github.com/doc-detective/doc-detective/commit/18eeb0fbd17c260f5c358ba866f52af00b74b28b))
* **affected:** track every file a spec reads, and shifted insertions ([cfeac53](https://github.com/doc-detective/doc-detective/commit/cfeac53278381bb4fed43b00c8b5403fb7f22134))
* **affected:** track mock files and .env, keep deleted cited lines ([5d08584](https://github.com/doc-detective/doc-detective/commit/5d08584cadf2c743c1d67c51af41c33bb6a1c24d))
* **affected:** track state, cookie, matrix, and checkFile inputs ([77e16cd](https://github.com/doc-detective/doc-detective/commit/77e16cdefa5a07b4e5a98fd66b2178752a129792))
* close selection gaps found in review ([deb8f16](https://github.com/doc-detective/doc-detective/commit/deb8f16df3eec05147333a1f22cc88853a26921d))
* find untracked changes from a subdirectory, as paths from the root ([fd62528](https://github.com/doc-detective/doc-detective/commit/fd625286b21098c3e3c50434dfae9e0521c3725c))
* ignore textconv when reading changed lines, and count OpenAPI requests as reaching your app ([8eca6ce](https://github.com/doc-detective/doc-detective/commit/8eca6ce31e91dda4516ab4a2c40d6171deecadb7))
* keep each page's {page} citation manifest to that page's lookup ([131d9d4](https://github.com/doc-detective/doc-detective/commit/131d9d4e8c5c8ad4ac2951dabdf5fd8f591f2b4a))
* **openapi:** resolve a description's relative $refs from its own location ([f29c9ef](https://github.com/doc-detective/doc-detective/commit/f29c9efa15e0c605d91e0e80cb73f68ccd954c12))
* warn when git can't return the patch, and count encrypted setup citations ([093e5d5](https://github.com/doc-detective/doc-detective/commit/093e5d5ef1ea586cc1d8817d86472d1c49ffd2d0))

## [5.17.1](https://github.com/doc-detective/doc-detective/compare/v5.17.0...v5.17.1) (2026-12-15)

### Bug Fixes

* **recorder:** count a page's `window.close()` only when the browser accepted it ([206a7fb](https://github.com/doc-detective/doc-detective/commit/206a7fbb59517123675eb860f07578f2ee5f014c))
* **recorder:** count blank tabs the page opened in later tab indexes ([d09d731](https://github.com/doc-detective/doc-detective/commit/d09d731ce62ccfdb4dd15d32b9ad2146016a60e1))
* **recorder:** don't click an iframe's control to replay a key pressed on it ([7def42c](https://github.com/doc-detective/doc-detective/commit/7def42cce61202221c4bd3ae6fe68fc2aee6ff8d))
* **recorder:** keep a kept step's own tab close while a run is muted ([ad70ba2](https://github.com/doc-detective/doc-detective/commit/ad70ba27eb69920ebf2dc08f1eb627a63ebfc53d))
* **recorder:** record a key pressed inside an iframe with its frame ([0228b2c](https://github.com/doc-detective/doc-detective/commit/0228b2cfc662a9a5dc282f8817486a4493ffb5d2))
* **recorder:** record an address-bar visit in a blank tab the page opened ([0e05487](https://github.com/doc-detective/doc-detective/commit/0e05487fada0d6ecb22fa5fc7b0a144c8c0d2aa5))
* **recorder:** stamp a tab's close with when the browser closed it ([6a4293d](https://github.com/doc-detective/doc-detective/commit/6a4293d8780f7f9e6a6b681ca714ba9f6df16a6f))
* **recorder:** tie a navigation's cause to its own tab ([285ecfb](https://github.com/doc-detective/doc-detective/commit/285ecfb3592e9bfb30853b02b19ea9a09d304355))

## [5.17.0](https://github.com/doc-detective/doc-detective/compare/v5.16.1...v5.17.0) (2026-12-14)

### Features

* **extension:** record in iframes and follow tabs the page opens ([b5397bc](https://github.com/doc-detective/doc-detective/commit/b5397bc08bf0263f99222d009f30ef22c151433e))
* **inspect:** see tabs and iframes over --stdio ([b37632d](https://github.com/doc-detective/doc-detective/commit/b37632df30714531507679495a9d48c9153c8dde))
* **recorder:** follow tabs the page opens, with `surface` ([0061777](https://github.com/doc-detective/doc-detective/commit/00617777bae24b902b226a602f0fe5e0ccf1ebc2))
* **recorder:** record and pick inside iframes, with `frame` ([d2d9a12](https://github.com/doc-detective/doc-detective/commit/d2d9a12e68ba15711dee358dcd429719cacbf7ba))

### Bug Fixes

* **inspect:** check a password field in the step's window and tab ([609041a](https://github.com/doc-detective/doc-detective/commit/609041a9049dc346214cc8bd882c9f02c2d1946f))
* **inspect:** check passwords in the step's tab, and keep replies to one tab ([d23f1f5](https://github.com/doc-detective/doc-detective/commit/d23f1f50a58ab31cbaa7588608d8e9109485f9a5))
* **inspect:** don't keep keys a recheck classified on another page ([593ca53](https://github.com/doc-detective/doc-detective/commit/593ca539ab1fcc5f8c9608f950638e01aa56fefe))
* **inspect:** don't keep typing into a field that couldn't be checked ([52ced61](https://github.com/doc-detective/doc-detective/commit/52ced615bf6824be3fb35da3863c37d842c808c7))
* **inspect:** drop refs when `tabs` leaves focus on another tab ([95694e7](https://github.com/doc-detective/doc-detective/commit/95694e75f435ff9953841ba83b0e3d8f7dc4c6bc))
* **inspect:** fail a suggestion when listing tabs fails ([c2a2b0c](https://github.com/doc-detective/doc-detective/commit/c2a2b0c9b52314f55e8aac7d56b3b32bb7f18cb7))
* **inspect:** keep a variable for a password field that appears mid-step ([71342e7](https://github.com/doc-detective/doc-detective/commit/71342e79620b3dd6fb4cd8ab1484b38a3b5dc0e3))
* **inspect:** keep tab reads and frame aliases on the right target ([f55fc82](https://github.com/doc-detective/doc-detective/commit/f55fc826c1fc1c42ccb714ff190259bd3e7eda39))
* **inspect:** list tabs even when the focused tab closes meanwhile ([12a81a9](https://github.com/doc-detective/doc-detective/commit/12a81a95f3a48f732eda1ca93c93208c8428d06a))
* **inspect:** mark the tab focus really landed on after `tabs` ([fcc714c](https://github.com/doc-detective/doc-detective/commit/fcc714c1573e2a0146697b8dce146594d3d84620))
* **inspect:** match a query's frame by its iframe, and read frames without scrolling ([a1e540d](https://github.com/doc-detective/doc-detective/commit/a1e540d71cde429194850942e287da681ed14787))
* **inspect:** name a tab's index when another tab's URL contains its URL ([eb3c7db](https://github.com/doc-detective/doc-detective/commit/eb3c7db182111f4d6342fe0f73ba7b6c9dbf5060))
* **inspect:** name the tab in every suggestion, and tell tabs that share a URL apart ([3b4a701](https://github.com/doc-detective/doc-detective/commit/3b4a7018995262a0e0ce6be2f1b38872b5f32f0d))
* **inspect:** name the tab on a suggested `runBrowserScript` step ([dcdb08b](https://github.com/doc-detective/doc-detective/commit/dcdb08be4e410abb38cef2bd07c248b676146ab9))
* **inspect:** pass frame selectors to the page as arguments ([5c9e97b](https://github.com/doc-detective/doc-detective/commit/5c9e97b906b802eddd805f6fc0da39ab30f8a106))
* **inspect:** read a relative XPath `frame` as XPath ([48778ea](https://github.com/doc-detective/doc-detective/commit/48778eae2b7673f0f59d627182b7851c262ae8f8))
* **inspect:** restore focus when a tab matcher switches windows ([94e3d13](https://github.com/doc-detective/doc-detective/commit/94e3d13bad35c5c477cb7fcfddf8eef6655e2c31))
* **inspect:** skip a tab that closes while `tabs` reads it ([bb2271c](https://github.com/doc-detective/doc-detective/commit/bb2271c14a43d5c38fa9b5c7831cd81bcb4e7715))
* **inspect:** wait for the step's tab before checking for a password ([5795b0d](https://github.com/doc-detective/doc-detective/commit/5795b0dab470e249706f1e1d1acc52fe011b0447))
* **recorder:** count a recorded tab's index over the tabs still open ([07bcfa7](https://github.com/doc-detective/doc-detective/commit/07bcfa749cec2083d36a7d5211636674d1bfa124))
* **recorder:** don't offer `elementAria` inside a cross-origin frame ([7c2e2fe](https://github.com/doc-detective/doc-detective/commit/7c2e2fe227249be03f0874fe8d411c36b473a0fa))
* **recorder:** don't switch tabs during a run, and replay tabs the user opens ([fe0730e](https://github.com/doc-detective/doc-detective/commit/fe0730ed219e11ec178fff5d7f457b0b46db5c25))
* **recorder:** mask a framed password, and keep password variables apart by frame and tab ([c30d8b8](https://github.com/doc-detective/doc-detective/commit/c30d8b8c8f5954b84ac3fadf532a617defc24f38))
* **recorder:** name the tab of an edit after a surface step, and skip tabs no step opened ([0fb1a8d](https://github.com/doc-detective/doc-detective/commit/0fb1a8d72944bae211954f1a74b81f775ca7bd8a))
* **recorder:** no closeSurface for a tab its own page closed ([908689e](https://github.com/doc-detective/doc-detective/commit/908689e0cfe08508ede7cae3eca2b9ef103eac2d))
* **recorder:** record a closeSurface when the browser refused window.close() ([e627e69](https://github.com/doc-detective/doc-detective/commit/e627e69824d7123a5c859d33f6370260363b1d15))
* **recorder:** record closing a followed tab as `closeSurface` ([5a9c59c](https://github.com/doc-detective/doc-detective/commit/5a9c59c9fb4490ebf87796a26755f8c6bd68c629))
* **recorder:** wait for a collection under way before running a step ([3172f01](https://github.com/doc-detective/doc-detective/commit/3172f0191718e083cd511100e326d57a44fb9267))

## [5.16.1](https://github.com/doc-detective/doc-detective/compare/v5.16.0...v5.16.1) (2026-12-13)

### Bug Fixes

* **inspect:** let Save test save an `--app` session in the Recorder window ([730a487](https://github.com/doc-detective/doc-detective/commit/730a487b0b607ab6966c96d7ca64d3cb30201236))

## [5.16.0](https://github.com/doc-detective/doc-detective/compare/v5.15.0...v5.16.0) (2026-12-13)

### Features

* **cli:** add --shard <index/total> ([6b83658](https://github.com/doc-detective/doc-detective/commit/6b8365896420c6c7b31c70164e1419ea98c78de7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([e2a1fd5](https://github.com/doc-detective/doc-detective/commit/e2a1fd565349150e67684b9f828a0f44bb56ef8d))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([12a6a5d](https://github.com/doc-detective/doc-detective/commit/12a6a5d14cf33902a9d03d0c85b38043b8b3bd30))
* **common:** add `shard` to config_v3 and report_v3 ([590ec29](https://github.com/doc-detective/doc-detective/commit/590ec293d791f7b1a0f40648956429d7bb73173c))
* **common:** add `shards` and per-spec `shardIndex` to results ([5e39899](https://github.com/doc-detective/doc-detective/commit/5e398992ec77f0589f14b5f33b1219346f12b5f7))
* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **core:** add mergeShardResults to combine a shard set's results ([0868ace](https://github.com/doc-detective/doc-detective/commit/0868ace631878f8fb8378034b19bafffdca1aa2f))
* **core:** add shard partition helpers ([b06e752](https://github.com/doc-detective/doc-detective/commit/b06e752be9b8679a264e1c5a08f03e962cc46536))
* **core:** run only this shard's slice with `shard` ([5bd5e3f](https://github.com/doc-detective/doc-detective/commit/5bd5e3f5d84254d83f00f3858f4c381b1c98f221))
* **editor:** add <dd-step-form> for editing one step ([8fb4848](https://github.com/doc-detective/doc-detective/commit/8fb4848661b5a26f8e2440a5b916ad0e878b1d53))
* **editor:** draw annotations as forms with a Type switch, and share the action picker ([33341ac](https://github.com/doc-detective/doc-detective/commit/33341ac560bdcb32044bad1c644ad7ced54a61f7))
* **editor:** export rateLocator, and add step targets and the action catalog ([3b1255a](https://github.com/doc-detective/doc-detective/commit/3b1255a7f299313673cf8db29501a963aec64f35))
* **editor:** number step rows, add a step menu and an action picker ([0b3a5ac](https://github.com/doc-detective/doc-detective/commit/0b3a5acede4f6406699ea5e8f98c02b0f675ea72))
* **editor:** run control, breakpoints, and insertion point in the test editor ([0b85c10](https://github.com/doc-detective/doc-detective/commit/0b85c1067c619064c7b670cb555603b0ad513fe2))
* **editor:** show icons on the Run, Step, Pause, and Stop buttons ([733cd9d](https://github.com/doc-detective/doc-detective/commit/733cd9d87575b45774461829fd71a487de4fd7a5))
* **editor:** theme the test editor with --dd-editor-* properties and dark defaults ([d4f200f](https://github.com/doc-detective/doc-detective/commit/d4f200fbbddab1ddd799344dc527aecc2809824a))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **goTo:** open file:// URLs ([185db4f](https://github.com/doc-detective/doc-detective/commit/185db4f2900d5f60dda874a153148c5a104a11c4))
* **inspect:** add --input and --test, and check them before starting ([7b29cc4](https://github.com/doc-detective/doc-detective/commit/7b29cc4d1b7fae0338428a4b1ad438f8e21da67c))
* **inspect:** add run control and spec-file opening for the Inspector ([6eda491](https://github.com/doc-detective/doc-detective/commit/6eda4913da4c0b325309266bf3171b05051fa0d3))
* **inspect:** count query and suggest matches with the runner's find ([fb4ee50](https://github.com/doc-detective/doc-detective/commit/fb4ee506125c6351d1ec1a71cf08c55a332e147b))
* **inspect:** keep record's password variable, not the password, in kept type steps ([5ef926a](https://github.com/doc-detective/doc-detective/commit/5ef926a95e8d6f42a527226b62f9dec04d9f7f2e))
* **inspect:** open a spec's test with --app, in the window or the terminal ([ee2dd20](https://github.com/doc-detective/doc-detective/commit/ee2dd2084e171b989cd03650b5036c7b29d79ffa))
* **inspect:** open, run, and extend a spec's test in the terminal ([4096343](https://github.com/doc-detective/doc-detective/commit/40963436dd7273b298d2e1b295f69a004a305dfe))
* **inspect:** open, run, and extend a spec's test over --stdio ([5587e0b](https://github.com/doc-detective/doc-detective/commit/5587e0bbc30254fe4240094b0a391bca97d969e4))
* **inspect:** open, run, and step through a test in the Inspector window ([d77957b](https://github.com/doc-detective/doc-detective/commit/d77957bf7a5b5c1f9d56192f02c777d81e4f8c86))
* **inspect:** rename the record command to inspect ([f09fbe5](https://github.com/doc-detective/doc-detective/commit/f09fbe5291720097cf7b4ff551a0e95172295d13))
* **inspect:** return the page's url and title from do ([50fe7eb](https://github.com/doc-detective/doc-detective/commit/50fe7eb39f942fc40611e9eb3979dd174b388494))
* **inspect:** start android apps on emulators through the runner's preflight ([cbbf513](https://github.com/doc-detective/doc-detective/commit/cbbf51354fa02db88468b93c3eaa6344980bfc1f))
* **merge:** refuse shards that ran with different configs ([afde17c](https://github.com/doc-detective/doc-detective/commit/afde17c095c5b9aa77974a00560bfa1836fdc65e))
* **record:** add --stdio and remove the inspect command ([15fc526](https://github.com/doc-detective/doc-detective/commit/15fc52699d6452bb3fc81f50865f991568bcab9f))
* **record:** add the windows accessibility recorder helper ([24cd6b7](https://github.com/doc-detective/doc-detective/commit/24cd6b71fe26daeea85f8ea8a59d4e438d9f1a1d))
* **record:** capture taps and typing on android emulators ([14204f4](https://github.com/doc-detective/doc-detective/commit/14204f4e40f56846153862ea71095eb3b22627e2))
* **recorder:** add the doc-detective inspect command ([d063d9a](https://github.com/doc-detective/doc-detective/commit/d063d9a947399421eda44a8b6efd2ecce2915c67))
* **recorder:** add the inspector engine over the runner's runStep ([ff25ee7](https://github.com/doc-detective/doc-detective/commit/ff25ee78c6f58de4b3b88190f8baff02a774296b))
* **recorder:** add the inspector's json-lines stdio transport ([2e20bd3](https://github.com/doc-detective/doc-detective/commit/2e20bd37a07c67b612522e54d0572a0949c27564))
* **recorder:** add the inspector's session core for every inspect op ([ee0e80b](https://github.com/doc-detective/doc-detective/commit/ee0e80b9288f7e6bc33f581f425ed44eed4d8f9e))
* **recorder:** add the macOS app recorder helper and build it on first use ([c05b2f7](https://github.com/doc-detective/doc-detective/commit/c05b2f7937dd07c22a8432400082078b0fd831fe))
* **recorder:** capture taps and typing on iOS simulators ([68b0099](https://github.com/doc-detective/doc-detective/commit/68b0099d5cf849b4ab6f9867a7f6648b80bf4183))
* **recorder:** choose recorded locators with the runner's find ([f0872a3](https://github.com/doc-detective/doc-detective/commit/f0872a3f4fb566c2f7a23de515510fc284b0ebe8))
* **recorder:** count a pick's matches with the runner's find ([6ccd9c9](https://github.com/doc-detective/doc-detective/commit/6ccd9c97d5da199243e923217e969453786f6a4e))
* **recorder:** describe browser pages as the inspector's element tree ([6b9bf4a](https://github.com/doc-detective/doc-detective/commit/6b9bf4a6301cadd6265269ca5dc22b959c084a2b))
* **recorder:** edit a picked element's step before trying or adding it ([15f7c38](https://github.com/doc-detective/doc-detective/commit/15f7c380caec9ee7b3706ead53ca60942db86371))
* **recorder:** forward /api/inspect to an inspect session ([e77b544](https://github.com/doc-detective/doc-detective/commit/e77b544d229754835eea477e07415ec5368e5333))
* **recorder:** give each later password field its own variable ([04eedf7](https://github.com/doc-detective/doc-detective/commit/04eedf7d5b5387c1ceede6e6525a50f868088bf3))
* **recorder:** inspect surfaces from the recorder window ([2fbc5cc](https://github.com/doc-detective/doc-detective/commit/2fbc5cc4f904af7ba2a7e9fa5b40cdc959acaf60))
* **recorder:** map app page source onto the inspector's element tree ([056af39](https://github.com/doc-detective/doc-detective/commit/056af39461a3c44b414c690008dbcc4a81dfc413))
* **recorder:** offer arrow, badge, and text annotations for a picked element ([4718362](https://github.com/doc-detective/doc-detective/commit/47183628fca4c7e77733605d8e92956a85e70e58))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** one-column Recorder window with an element panel ([8b446ff](https://github.com/doc-detective/doc-detective/commit/8b446ff54aaa09b138ac5fad9aad9df23b7afa94))
* **recorder:** open More actions in the shared action picker ([a69b375](https://github.com/doc-detective/doc-detective/commit/a69b375a04754b5a22d88b28b121788762bf5d3f))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** rate app locators and disable browser-only actions on apps ([73c6a24](https://github.com/doc-detective/doc-detective/commit/73c6a24e024847b503bd99928dfea07940fc696b))
* **recorder:** record Android swipes and typing that lands before the first refresh ([759e830](https://github.com/doc-detective/doc-detective/commit/759e830f821239b05cad1061e5db37451f6d481d))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** report inspect mode, surfaces, and screenshots to the window ([fb0b2ea](https://github.com/doc-detective/doc-detective/commit/fb0b2eaa8ca48667232dc2160f976fc8b2ccc0a9))
* **recorder:** run a step on the page for the Recorder window ([28fe376](https://github.com/doc-detective/doc-detective/commit/28fe37646ff1be750b0c2875a44bc1bdb80b87a4))
* **recorder:** run the macOS helper and map its start failures ([058f862](https://github.com/doc-detective/doc-detective/commit/058f86236f84da3d51bd3ddc523c0a4f79a1d370))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))
* **recorder:** start iOS simulator apps in the recorder's engine ([f11cf24](https://github.com/doc-detective/doc-detective/commit/f11cf244e7617601c0338d9630b4b9c09fc139da))
* **recorder:** turn native app events into recorder steps ([7f6dde3](https://github.com/doc-detective/doc-detective/commit/7f6dde37d69c9a442c27804f8592d0889ecd87ee))
* **record:** record Enter, Tab, and Escape in Windows and macOS apps ([a7b27ae](https://github.com/doc-detective/doc-detective/commit/a7b27ae8bd2fe7105e00b14b8f1702c4356f7024)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)
* **record:** record macOS apps and iOS simulator apps with --app ([85897d3](https://github.com/doc-detective/doc-detective/commit/85897d353e1fc2d9552b2005c4c47b691c1362ad))
* **record:** record windows apps and android emulator apps with --app ([23eca3f](https://github.com/doc-detective/doc-detective/commit/23eca3f42c447e8b373963c5f8cdf8f1161c37dd))
* **shard:** report `specKeys` and `runKey` in a shard's results ([ef3a1e4](https://github.com/doc-detective/doc-detective/commit/ef3a1e494f56ac08b9561b3b39b63fb709007e4e))
* **type:** press $DELETE$ and $BACKSPACE$ on macOS app surfaces ([5d3982a](https://github.com/doc-detective/doc-detective/commit/5d3982adb43fafa35c181a3cf22ff02c098b1eee))
* **type:** press Enter, Tab, and Escape on Windows and macOS app surfaces ([28421a9](https://github.com/doc-detective/doc-detective/commit/28421a9343a25b9e333e1aa4bde12468fd90b12c)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)

### Bug Fixes

* **app-surface:** find WebView elements and recorded XPaths in Android apps ([6e997f6](https://github.com/doc-detective/doc-detective/commit/6e997f675f793dd101ef2722c0a8ca000c39e2a9))
* **app-surface:** swipe Android pages from the center and wait out a find's timeout ([4f31315](https://github.com/doc-detective/doc-detective/commit/4f313159fc299e0a7ca39fcbaefebc57f56078e1))
* **app:** match app element text like web text (ADR 01275) ([46c4249](https://github.com/doc-detective/doc-detective/commit/46c4249f0372da8e2ac4ba4725c98ef9f8ff9247))
* **apps:** find an android element by resource-id through the id strategy ([de0dc28](https://github.com/doc-detective/doc-detective/commit/de0dc28617d3e8f05e3f9cd9dc5b84a616cfeb94))
* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([442bf92](https://github.com/doc-detective/doc-detective/commit/442bf9250d4df1267bb118bbb7fcb7ec9278b87c))
* **extension:** answer a failed storage write with an error ([1b1a986](https://github.com/doc-detective/doc-detective/commit/1b1a986ca7f4d93eba70e44bb90e3915871fbeaa))
* **extension:** ask before clearing without confirm(), and drain writes before Stop and Pick ([e87bb63](https://github.com/doc-detective/doc-detective/commit/e87bb63fb32aa30049dc07d8620bafc41aa5452b))
* **extension:** clear the draft only after the page confirms start ([cf465b8](https://github.com/doc-detective/doc-detective/commit/cf465b8e9ad3d07644f09a8865483c8b4a20006c))
* **extension:** keep the draft on a failed start, and report unsaved edits ([7598456](https://github.com/doc-detective/doc-detective/commit/759845628b99d8d9d5f9a616ed64b6725df96548))
* **extension:** keep the popup's edited test across reopening ([8741562](https://github.com/doc-detective/doc-detective/commit/87415624406032894448ebf0ecba6de08b59edd5))
* **extension:** report a rejected start, stop, or copy in the popup ([58e3550](https://github.com/doc-detective/doc-detective/commit/58e3550016904db4a4bc3cd30133909a3181e39b))
* **extension:** report start and storage failures, and lock edits while recording ([aafe60b](https://github.com/doc-detective/doc-detective/commit/aafe60b739a8439ec3c9c7128308c3b45aec836d))
* **extension:** start in one write, and keep the unsaved-edit warning beside errors ([78d8209](https://github.com/doc-detective/doc-detective/commit/78d8209ea3b629dee8215fccb12e8ab172611c24))
* **find:** look up a regex elementAria from Chrome's accessibility tree ([fda064e](https://github.com/doc-detective/doc-detective/commit/fda064e02aca70232019d8e7ce3da2a83cf66d31))
* **find:** look up exact elementAria and elementClass without scanning every element ([a65bc73](https://github.com/doc-detective/doc-detective/commit/a65bc73f4aece40e476bc341d9c818f6f9ff60d9))
* **find:** quote an id or test id that holds a double quote ([aed3f2c](https://github.com/doc-detective/doc-detective/commit/aed3f2c85713bd9a3f88d7c72fc51d4e0cc848fa))
* **inspect:** check every query pattern, and keep the stopped notice ([35d8a4d](https://github.com/doc-detective/doc-detective/commit/35d8a4d10d8be6e6d09d3afc98968c4f989a8d46))
* **inspect:** count --app's own startSurface as already run with --input ([ae9427a](https://github.com/doc-detective/doc-detective/commit/ae9427a82cbac692737deec801050c11691c62da))
* **inspect:** guard app teardown and tree platform, use async fs, stop enter wait ([657c727](https://github.com/doc-detective/doc-detective/commit/657c7270a6a8c9c8ea511f0c4d4578c92788bfed))
* **inspect:** ignore a byte order mark before the first --stdio request ([27cc1b3](https://github.com/doc-detective/doc-detective/commit/27cc1b3e45fd5b85dd88e87960c38d1891bbf6fb))
* **inspect:** keep --json and --quiet written before `inspect` ([c3e2d4a](https://github.com/doc-detective/doc-detective/commit/c3e2d4a60ac5bf4a5d7efec859733d7d2903d035))
* **inspect:** keep run state out of ready for a new test ([490c8b1](https://github.com/doc-detective/doc-detective/commit/490c8b15ca73f770a1c4f8fa26d715684bc2aa1b))
* **inspect:** keep stdout protocol-only under --stdio ([400ef52](https://github.com/doc-detective/doc-detective/commit/400ef5290bdc5ef1e56e482965860db41f154b1a))
* **inspect:** match app selectors in one walk and refuse a bad text pattern ([0d22a88](https://github.com/doc-detective/doc-detective/commit/0d22a886377b0f0a5ebb79e2fefcd2c73a4b4db3))
* **inspect:** never overwrite an --output that appears mid-session ([c6ae545](https://github.com/doc-detective/doc-detective/commit/c6ae5453fc434deae53977baa35c44a5e1403a5c))
* **inspect:** open Chrome for a goTo when no browser is open ([3233c3d](https://github.com/doc-detective/doc-detective/commit/3233c3d8a2bbbc35994051f2385da0d1ab2e7661))
* **inspect:** record no goTo for Chrome's blank page ([f2fde48](https://github.com/doc-detective/doc-detective/commit/f2fde484982e54e4945ddad28deb5eb1caa9c42b))
* **inspect:** refuse a query with no locator field ([f65ace5](https://github.com/doc-detective/doc-detective/commit/f65ace59273577e29ad24d4cd6fff1a9cbc60cfb))
* **inspect:** show the already-run startSurface in ready, and name file:// in the url help ([06146df](https://github.com/doc-detective/doc-detective/commit/06146df75de60e846d32abbaf042e4083f442191))
* **inspect:** write the --stdio BOM as an escape, and check do's title shape ([b6eb8b1](https://github.com/doc-detective/doc-detective/commit/b6eb8b17c86038f2d065eef1c557449800cca2dd))
* **merge:** check each spec's content digest, and widen the comparison warning ([c01e16f](https://github.com/doc-detective/doc-detective/commit/c01e16f2ac191a52a25afe777a1c8f463cf9af1a))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([1b1690b](https://github.com/doc-detective/doc-detective/commit/1b1690b04b294e261b85107ce8daf40cc47c4f71))
* **merge:** check shards by run identity and keep captures reachable ([0955b68](https://github.com/doc-detective/doc-detective/commit/0955b68d296f6c8deb3114985c8fc524753d8734))
* **merge:** don't name config in the different-runs message ([3e74dde](https://github.com/doc-detective/doc-detective/commit/3e74ddef6d8523239defb9abb160d2d8589fe800))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([226c829](https://github.com/doc-detective/doc-detective/commit/226c829b0969c4217cbacda88341bdc57c222f4a))
* **merge:** name read errors in words, and keep the comparison warning at error ([d163f02](https://github.com/doc-detective/doc-detective/commit/d163f02ccb2bb524a803dc180d26ea7244845d30))
* **merge:** name the cause when a results path can't be listed ([373f17f](https://github.com/doc-detective/doc-detective/commit/373f17fa6dbcbc2c4a9a1556e9afc4754070e685))
* **merge:** never take the merged `fixed` count below 0 ([94b76c5](https://github.com/doc-detective/doc-detective/commit/94b76c578d16b4700611a4fdcffad147a6ab74a2))
* **merge:** reserve the run folder exclusively, and tighten two checks ([ef846b7](https://github.com/doc-detective/doc-detective/commit/ef846b7256dbd4d8ba77b1de9f146d551fb5057f))
* **record:** clear a windows field that held text before typing ([aca334c](https://github.com/doc-detective/doc-detective/commit/aca334c9117cfd082ddf6ef60a8f01c4f0e2c843))
* **recorder:** ask before start recording clears the side panel's steps ([e783dd0](https://github.com/doc-detective/doc-detective/commit/e783dd045de7667df5a631ce1ddc8eb6a0a0f270))
* **recorder:** check locators of channel events, and honor a disabled fieldset ([4c21a55](https://github.com/doc-detective/doc-detective/commit/4c21a556e3ca3b910f1b8346c21725887f102c23))
* **recorder:** check locators of events that arrive during the last collection ([297a06c](https://github.com/doc-detective/doc-detective/commit/297a06caf20cf2da6fa517f0ced222266d43e009))
* **recorder:** clean up on sigterm and report an unreachable extension worker ([0995e67](https://github.com/doc-detective/doc-detective/commit/0995e6745a2ab122d91dbc808cf03a5e245417f9))
* **recorder:** close the recorder window when its setup fails ([93c81bc](https://github.com/doc-detective/doc-detective/commit/93c81bc5b72885cfe250dfbd8f890d14201fb259))
* **recorder:** compare token bytes, cap the request body, and catch handler errors ([7a2f0df](https://github.com/doc-detective/doc-detective/commit/7a2f0dfe226d30d19836f1b6213febd8b4533e89))
* **recorder:** copy the session's surface tags into the inspect editor's steps ([886df45](https://github.com/doc-detective/doc-detective/commit/886df452ac53e04f49911ebc7238bc395d268413))
* **recorder:** don't pair a new-tab link click with a later visit ([d27c09f](https://github.com/doc-detective/doc-detective/commit/d27c09f249bbfaf47bb5d0738985a675a1ae2955))
* **recorder:** don't promote a locator that matched two elements when the event happened ([58ed558](https://github.com/doc-detective/doc-detective/commit/58ed558b5edd6a59f8cbae01f82017df487621e3))
* **recorder:** don't record a run step's own click when it arrives late ([8bb2e3a](https://github.com/doc-detective/doc-detective/commit/8bb2e3a99d25d88f66cf5e36518073cc437c22fb))
* **recorder:** don't record a Windows field's background changes as typing ([a00f106](https://github.com/doc-detective/doc-detective/commit/a00f106070d77b25cfa3cff391aa69b729b28ad9))
* **recorder:** drop a navigation only after a click or enter that navigates by itself ([278aa5a](https://github.com/doc-detective/doc-detective/commit/278aa5a2a9fb0abede524722dcf122ee0b6e1d93))
* **recorder:** drop a navigation only right after the click or enter that caused it ([b59d483](https://github.com/doc-detective/doc-detective/commit/b59d48328da2b5ab92476d003588c7eb7531c59a))
* **recorder:** drop a tap whose handling fails instead of crashing the android capture ([37ea0d7](https://github.com/doc-detective/doc-detective/commit/37ea0d70058d53f62ecd7a144a6accf5d78219f6))
* **recorder:** escape every regex metacharacter in the touchscreen grep ([14beb7d](https://github.com/doc-detective/doc-detective/commit/14beb7dc2b7222eb7e935b95298e5032b544c362))
* **recorder:** find a form's default button among image inputs too ([50c38f8](https://github.com/doc-detective/doc-detective/commit/50c38f8b0f48936ef21f65a7d3dd479dd2d6e83a))
* **recorder:** flush typing when a macOS app quits, and guard its target ([2629ab1](https://github.com/doc-detective/doc-detective/commit/2629ab142368cb9c145c790dbcfb7007ddea8144))
* **recorder:** give inspect screenshots a long-form temp path ([52ee9e1](https://github.com/doc-detective/doc-detective/commit/52ee9e14678daf2f17430fc61dca1e0188fc94fd))
* **recorder:** honor global flags, json output, and the no-overwrite promise ([6f33aca](https://github.com/doc-detective/doc-detective/commit/6f33acacec6b9b4dd3606dde2994d9582946ff57))
* **recorder:** keep a pick click from canceling a pending navigating click ([9920e72](https://github.com/doc-detective/doc-detective/commit/9920e722a9a5def4da78e51ed4fc1c6c14564f5b))
* **recorder:** keep an extension pick only from the tab it was asked of ([ea18449](https://github.com/doc-detective/doc-detective/commit/ea18449b48a3579e246e13f3945e105bf4d95449))
* **recorder:** keep card numbers out of picks and retry a covered Character Map ([35b1e80](https://github.com/doc-detective/doc-detective/commit/35b1e802be590bcf9e43f7a8d9daa4c0156c3456))
* **recorder:** keep events that arrive while the last locators are checked ([de45776](https://github.com/doc-detective/doc-detective/commit/de457769b2a9171b98ad6d876c8530f06381169e))
* **recorder:** keep every test's kept steps after the checklist ([dc5f91b](https://github.com/doc-detective/doc-detective/commit/dc5f91b3e7136053da1437a0c9c5bef3debb5dbf))
* **recorder:** keep recorded steps collapsed and widen the steps column ([fe9f178](https://github.com/doc-detective/doc-detective/commit/fe9f178e4b4fcd66f3dc40c2dff53ead6c16e3bd))
* **recorder:** keep sent events through a failed drain, and warn when steps may be lost ([990dfac](https://github.com/doc-detective/doc-detective/commit/990dfac7abebc5301d1c2cb71ce4bb41be96e454))
* **recorder:** keep the extension's event queue going after a failed storage write ([64575bb](https://github.com/doc-detective/doc-detective/commit/64575bb805d8a1b93ff686a57fc32f3bcf105e27))
* **recorder:** keep the space after the touchscreen path in the getevent grep ([a28f386](https://github.com/doc-detective/doc-detective/commit/a28f386a68f453c9784fcaf3aacf562dbc5f8fe9))
* **recorder:** keep the token out of the URL and refuse cross-origin API calls ([e12bdb1](https://github.com/doc-detective/doc-detective/commit/e12bdb1a4c20d330078b1165150cf921c826c460))
* **recorder:** locate by text only for interactive roles ([30627c0](https://github.com/doc-detective/doc-detective/commit/30627c0646d7b298ae39ca3bb38a6b4e7d295957))
* **recorder:** map real NovaWindows page source in the inspector tree ([f8b0d53](https://github.com/doc-detective/doc-detective/commit/f8b0d5313b42f4a4610e02e9aafb53e917f57e92))
* **recorder:** mask environment values in the record result line ([960ae85](https://github.com/doc-detective/doc-detective/commit/960ae85d73bdb7a8a42b64a58c2a9773ee1ae682))
* **recorder:** name the cause when an app's target or helper can't start ([5b03082](https://github.com/doc-detective/doc-detective/commit/5b030828576d72a696305d66c30e1098845397a3))
* **recorder:** never close an app the inspector didn't launch ([df4de13](https://github.com/doc-detective/doc-detective/commit/df4de13856a947b22cc6c944edcd39484eee2de6))
* **recorder:** parse a windows page source as a windows tree ([12d5e0c](https://github.com/doc-detective/doc-detective/commit/12d5e0cb4bf3bef1f32a5aa9402cf23561959aa5))
* **recorder:** re-check page locators in app recordings and keep a later Start ([84e59da](https://github.com/doc-detective/doc-detective/commit/84e59da137aa391563014c18600a68498491f7c6))
* **recorder:** read a negative `since` from the start of the events ([a342173](https://github.com/doc-detective/doc-detective/commit/a342173e6bef4122b43e03c0f8e890c9471c42af))
* **recorder:** read a windows field's value before keys and on blur ([8fda830](https://github.com/doc-detective/doc-detective/commit/8fda830d051c2083e4d32617711b284691748099))
* **recorder:** read the main display's touchscreen on api 34 emulators ([aa5747d](https://github.com/doc-detective/doc-detective/commit/aa5747d330a22a9eb19a74b56df06256fca98dbe))
* **recorder:** record a field a tap opened without delete keys ([9ed26ea](https://github.com/doc-detective/doc-detective/commit/9ed26ea7b09a89f1412d82bdaf5b440f77d4107a))
* **recorder:** record only the page's window, not the Recorder window ([d8fa2be](https://github.com/doc-detective/doc-detective/commit/d8fa2bed9803dd4e4c9e58499a05a059eedbeec2))
* **recorder:** record typing in card and one-time-code fields as a variable ([41bfc88](https://github.com/doc-detective/doc-detective/commit/41bfc881177c69a06104e598bc55c57f9a0746e9))
* **recorder:** refuse a touchscreen path that isn't a plain input device ([cf9eaba](https://github.com/doc-detective/doc-detective/commit/cf9eabadddc3a7bba0a9889d2d3ccd6fa07a6e88))
* **recorder:** replay field edits, keyboard focus, and address-bar visits faithfully ([620c4f0](https://github.com/doc-detective/doc-detective/commit/620c4f024307c37322e420cd5287413a5d61425a))
* **recorder:** retry a failed window check instead of ending the recording ([079f824](https://github.com/doc-detective/doc-detective/commit/079f8246fcfe7d1a15f3395de9e5f50d327b697c))
* **recorder:** run the window's first step only once the window is open ([fda14ef](https://github.com/doc-detective/doc-detective/commit/fda14ef12a89ff668d2dee5e25efe1c6c1ee2af2))
* **recorder:** save events still arriving after the last checks, and say they're unchecked ([29ac309](https://github.com/doc-detective/doc-detective/commit/29ac309219f64ab1092f831f37bff5eba9d8ecf4))
* **recorder:** send events over bidi, follow implicit submission, and retry the last drain ([f155950](https://github.com/doc-detective/doc-detective/commit/f1559500646fe06582bb133bf1e1e9cd0cc0fd3f))
* **recorder:** set a click or enter's navigates flag after the page's handlers run ([29937aa](https://github.com/doc-detective/doc-detective/commit/29937aa6c564524745826d4f0e6b188de22647fa))
* **recorder:** show the in-progress step and refresh the Inspect tab while recording ([83caf49](https://github.com/doc-detective/doc-detective/commit/83caf49a31dea145e92b83782c0b8aea2981ddcc))
* **recorder:** show the recording stopped in the recorder window ([de31ce1](https://github.com/doc-detective/doc-detective/commit/de31ce138db6eaae0f91c489e026a1ed966b5ee9))
* **recorder:** skip a channel message that isn't JSON ([27d9979](https://github.com/doc-detective/doc-detective/commit/27d99798146de83f4d74520d701dc2bb12d020fb))
* **recorder:** start the inspect window's editor from the kept steps ([99de387](https://github.com/doc-detective/doc-detective/commit/99de387ba412174f4da1deb35becd91b895a3688))
* **recorder:** stop polling and disable save once the spec is saved ([2b9be73](https://github.com/doc-detective/doc-detective/commit/2b9be73db8358a1a1f2a636c17fda215bfd56b80))
* **recorder:** trace page drain errors during an app recording ([a0b0db0](https://github.com/doc-detective/doc-detective/commit/a0b0db07cf57795fef3ed336638489f15bbcd101))
* **recorder:** type a recorded `$` as text, not a key token or variable ([d65c7fa](https://github.com/doc-detective/doc-detective/commit/d65c7fa558f9d0c3f5176d8b7cba78f0f377191d))
* **recorder:** wait longer before revoking a saved file's URL ([b596723](https://github.com/doc-detective/doc-detective/commit/b5967232277ed977df9ffb5914dd8c17d89a7087))
* **record:** exit after enter when stdin is a pipe that stays open ([0d82d85](https://github.com/doc-detective/doc-detective/commit/0d82d85095ee8baebdd67f86bc5df4103c848d26))
* **record:** keep watching a windows field when another window raises focus ([561e440](https://github.com/doc-detective/doc-detective/commit/561e4408aed0bebcfb0ce58dbe94d9b978dd3a8a))
* **record:** leave out keys a windows app's type step can't press ([e1f2a4d](https://github.com/doc-detective/doc-detective/commit/e1f2a4d0f31210e85742ebabbf07ac9d1e60158f))
* **record:** let a backlogged windows helper drain before stop kills it ([67bb9c6](https://github.com/doc-detective/doc-detective/commit/67bb9c66001fc7e835cb0c6146cec5347a36f76d))
* **record:** read a windows field's baseline as its focus event arrives ([166d3a4](https://github.com/doc-detective/doc-detective/commit/166d3a49834f7a11c9a8407bcfea60911c49984c))
* **record:** show the windows helper's own error when it can't start ([eb226c8](https://github.com/doc-detective/doc-detective/commit/eb226c8ef9dbb32cc2a1ecf35a62ab11eee0c623))
* **record:** wait for getevent to open the android touchscreen ([e1336df](https://github.com/doc-detective/doc-detective/commit/e1336dfce9905f7831255e17f799d86a3d4af51b))
* **runner:** read getRunner's Appium output so the session keeps answering ([3d3e104](https://github.com/doc-detective/doc-detective/commit/3d3e104c1ed6d2ca1686141882705b15c4e24a48))
* **runtime:** retry the toolchain install's final move while Windows holds the files ([#1189](https://github.com/doc-detective/doc-detective/issues/1189)) ([999f29e](https://github.com/doc-detective/doc-detective/commit/999f29e50ab3166d402686175854439f9dee4456))
* **runtime:** send installer progress to stderr so JIT installs keep stdout clean ([#1190](https://github.com/doc-detective/doc-detective/issues/1190)) ([947c1d1](https://github.com/doc-detective/doc-detective/commit/947c1d11c66a4d31464a22e5728f04f85379f9c9))
* **shard:** break a remote spec's tie on its download name ([62fbfc9](https://github.com/doc-detective/doc-detective/commit/62fbfc9db45bfcdde5972ddf80c734590d8b3a5b))
* **shard:** cut a URL's query without a backtracking regex ([3b61073](https://github.com/doc-detective/doc-detective/commit/3b61073451fde2a2fafd8adefdb0eff69e1ea7db))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([f2fc9c8](https://github.com/doc-detective/doc-detective/commit/f2fc9c8bc8aa6889a12dacb29bb4621bbfff5282))
* **shard:** keep `shard` in results when filters leave no specs ([300e83f](https://github.com/doc-detective/doc-detective/commit/300e83f39c8f1d11894050d836b7e69f0a33841c))
* **shard:** keep a setup-only dry-run plan's specs ([e11d1c5](https://github.com/doc-detective/doc-detective/commit/e11d1c52ec5c0cb498460d8ccc528cbee49474db))
* **shard:** keep the download map through a pre-resolved merge ([ba1ae30](https://github.com/doc-detective/doc-detective/commit/ba1ae30b10a3b333356bf701fea3bb067b4e8633))
* **shard:** keep URL credentials and query out of remote spec IDs ([e7f7632](https://github.com/doc-detective/doc-detective/commit/e7f763234ec87a164a7db976be06832c118afb4a))
* **shard:** key specs by their own file and fold content into `runKey` ([baa133d](https://github.com/doc-detective/doc-detective/commit/baa133d94bbfbeb99d167b38209cd0ef81fef7fd))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([1c8582b](https://github.com/doc-detective/doc-detective/commit/1c8582b2e039e69cf401627c1bdd1689c375cf1a))
* **shard:** refuse a --shard index with leading zeros at the flag ([85844a9](https://github.com/doc-detective/doc-detective/commit/85844a959fadac1babc43a16cbbc077563055bdd))
* **shard:** regenerate references and address review ([8546223](https://github.com/doc-detective/doc-detective/commit/85462234bba533b24c34a2e325dd387edceabcfb))
* **shard:** reject shard numbers past the safe-integer range ([f3b9a1b](https://github.com/doc-detective/doc-detective/commit/f3b9a1be2288b5c3dc9b981c21b06df15eed93c7))
* **shard:** shard before the runtime preflight ([ff52faf](https://github.com/doc-detective/doc-detective/commit/ff52fafdbc9777f18fac1511520216e619447491))
* **shard:** skip browser detection for an empty API shard ([8318fc1](https://github.com/doc-detective/doc-detective/commit/8318fc12e03c6c97761fffd2828aac32013a502a))
* **shard:** skip the running line when the run has no main specs ([e87d698](https://github.com/doc-detective/doc-detective/commit/e87d69801b507de2f0f0e4d86baa3aa07c362444))
* **shard:** tell remote specs apart by query, and digest the parsed text ([4119746](https://github.com/doc-detective/doc-detective/commit/4119746297c42ddc3067278d5fd8eee58edcaa04))
* **surfaces:** read iOS ids from `name`, count exact matches first, and report page-source errors ([3f84308](https://github.com/doc-detective/doc-detective/commit/3f843081963ccd492ded96193c76cc242e59bdc8))
* **type:** press $DELETE$ and $BACKSPACE$ on windows app surfaces ([6d06523](https://github.com/doc-detective/doc-detective/commit/6d06523f56d44ab4fcd45e62a81651cb7c4fc0a0))

### Performance Improvements

* **record:** send only new events on each recorder poll ([424a344](https://github.com/doc-detective/doc-detective/commit/424a344d88b80aa7d4f293cc777bcb80b1e3a465))

## [5.16.0-recorder.2](https://github.com/doc-detective/doc-detective/compare/v5.16.0-recorder.1...v5.16.0-recorder.2) (2026-12-13)

### Bug Fixes

* **recorder:** don't record a run step's own click when it arrives late ([8bb2e3a](https://github.com/doc-detective/doc-detective/commit/8bb2e3a99d25d88f66cf5e36518073cc437c22fb))

## [5.16.0-recorder.1](https://github.com/doc-detective/doc-detective/compare/v5.15.0...v5.16.0-recorder.1) (2026-12-13)

### Features

* **cli:** add --shard <index/total> ([6b83658](https://github.com/doc-detective/doc-detective/commit/6b8365896420c6c7b31c70164e1419ea98c78de7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([e2a1fd5](https://github.com/doc-detective/doc-detective/commit/e2a1fd565349150e67684b9f828a0f44bb56ef8d))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([12a6a5d](https://github.com/doc-detective/doc-detective/commit/12a6a5d14cf33902a9d03d0c85b38043b8b3bd30))
* **common:** add `shard` to config_v3 and report_v3 ([590ec29](https://github.com/doc-detective/doc-detective/commit/590ec293d791f7b1a0f40648956429d7bb73173c))
* **common:** add `shards` and per-spec `shardIndex` to results ([5e39899](https://github.com/doc-detective/doc-detective/commit/5e398992ec77f0589f14b5f33b1219346f12b5f7))
* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **core:** add mergeShardResults to combine a shard set's results ([0868ace](https://github.com/doc-detective/doc-detective/commit/0868ace631878f8fb8378034b19bafffdca1aa2f))
* **core:** add shard partition helpers ([b06e752](https://github.com/doc-detective/doc-detective/commit/b06e752be9b8679a264e1c5a08f03e962cc46536))
* **core:** run only this shard's slice with `shard` ([5bd5e3f](https://github.com/doc-detective/doc-detective/commit/5bd5e3f5d84254d83f00f3858f4c381b1c98f221))
* **editor:** add <dd-step-form> for editing one step ([8fb4848](https://github.com/doc-detective/doc-detective/commit/8fb4848661b5a26f8e2440a5b916ad0e878b1d53))
* **editor:** draw annotations as forms with a Type switch, and share the action picker ([33341ac](https://github.com/doc-detective/doc-detective/commit/33341ac560bdcb32044bad1c644ad7ced54a61f7))
* **editor:** export rateLocator, and add step targets and the action catalog ([3b1255a](https://github.com/doc-detective/doc-detective/commit/3b1255a7f299313673cf8db29501a963aec64f35))
* **editor:** number step rows, add a step menu and an action picker ([0b3a5ac](https://github.com/doc-detective/doc-detective/commit/0b3a5acede4f6406699ea5e8f98c02b0f675ea72))
* **editor:** run control, breakpoints, and insertion point in the test editor ([0b85c10](https://github.com/doc-detective/doc-detective/commit/0b85c1067c619064c7b670cb555603b0ad513fe2))
* **editor:** show icons on the Run, Step, Pause, and Stop buttons ([733cd9d](https://github.com/doc-detective/doc-detective/commit/733cd9d87575b45774461829fd71a487de4fd7a5))
* **editor:** theme the test editor with --dd-editor-* properties and dark defaults ([d4f200f](https://github.com/doc-detective/doc-detective/commit/d4f200fbbddab1ddd799344dc527aecc2809824a))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **goTo:** open file:// URLs ([185db4f](https://github.com/doc-detective/doc-detective/commit/185db4f2900d5f60dda874a153148c5a104a11c4))
* **inspect:** add --input and --test, and check them before starting ([7b29cc4](https://github.com/doc-detective/doc-detective/commit/7b29cc4d1b7fae0338428a4b1ad438f8e21da67c))
* **inspect:** add run control and spec-file opening for the Inspector ([6eda491](https://github.com/doc-detective/doc-detective/commit/6eda4913da4c0b325309266bf3171b05051fa0d3))
* **inspect:** count query and suggest matches with the runner's find ([fb4ee50](https://github.com/doc-detective/doc-detective/commit/fb4ee506125c6351d1ec1a71cf08c55a332e147b))
* **inspect:** keep record's password variable, not the password, in kept type steps ([5ef926a](https://github.com/doc-detective/doc-detective/commit/5ef926a95e8d6f42a527226b62f9dec04d9f7f2e))
* **inspect:** open a spec's test with --app, in the window or the terminal ([ee2dd20](https://github.com/doc-detective/doc-detective/commit/ee2dd2084e171b989cd03650b5036c7b29d79ffa))
* **inspect:** open, run, and extend a spec's test in the terminal ([4096343](https://github.com/doc-detective/doc-detective/commit/40963436dd7273b298d2e1b295f69a004a305dfe))
* **inspect:** open, run, and extend a spec's test over --stdio ([5587e0b](https://github.com/doc-detective/doc-detective/commit/5587e0bbc30254fe4240094b0a391bca97d969e4))
* **inspect:** open, run, and step through a test in the Inspector window ([d77957b](https://github.com/doc-detective/doc-detective/commit/d77957bf7a5b5c1f9d56192f02c777d81e4f8c86))
* **inspect:** rename the record command to inspect ([f09fbe5](https://github.com/doc-detective/doc-detective/commit/f09fbe5291720097cf7b4ff551a0e95172295d13))
* **inspect:** return the page's url and title from do ([50fe7eb](https://github.com/doc-detective/doc-detective/commit/50fe7eb39f942fc40611e9eb3979dd174b388494))
* **inspect:** start android apps on emulators through the runner's preflight ([cbbf513](https://github.com/doc-detective/doc-detective/commit/cbbf51354fa02db88468b93c3eaa6344980bfc1f))
* **merge:** refuse shards that ran with different configs ([afde17c](https://github.com/doc-detective/doc-detective/commit/afde17c095c5b9aa77974a00560bfa1836fdc65e))
* **record:** add --stdio and remove the inspect command ([15fc526](https://github.com/doc-detective/doc-detective/commit/15fc52699d6452bb3fc81f50865f991568bcab9f))
* **record:** add the windows accessibility recorder helper ([24cd6b7](https://github.com/doc-detective/doc-detective/commit/24cd6b71fe26daeea85f8ea8a59d4e438d9f1a1d))
* **record:** capture taps and typing on android emulators ([14204f4](https://github.com/doc-detective/doc-detective/commit/14204f4e40f56846153862ea71095eb3b22627e2))
* **recorder:** add the doc-detective inspect command ([d063d9a](https://github.com/doc-detective/doc-detective/commit/d063d9a947399421eda44a8b6efd2ecce2915c67))
* **recorder:** add the inspector engine over the runner's runStep ([ff25ee7](https://github.com/doc-detective/doc-detective/commit/ff25ee78c6f58de4b3b88190f8baff02a774296b))
* **recorder:** add the inspector's json-lines stdio transport ([2e20bd3](https://github.com/doc-detective/doc-detective/commit/2e20bd37a07c67b612522e54d0572a0949c27564))
* **recorder:** add the inspector's session core for every inspect op ([ee0e80b](https://github.com/doc-detective/doc-detective/commit/ee0e80b9288f7e6bc33f581f425ed44eed4d8f9e))
* **recorder:** add the macOS app recorder helper and build it on first use ([c05b2f7](https://github.com/doc-detective/doc-detective/commit/c05b2f7937dd07c22a8432400082078b0fd831fe))
* **recorder:** capture taps and typing on iOS simulators ([68b0099](https://github.com/doc-detective/doc-detective/commit/68b0099d5cf849b4ab6f9867a7f6648b80bf4183))
* **recorder:** choose recorded locators with the runner's find ([f0872a3](https://github.com/doc-detective/doc-detective/commit/f0872a3f4fb566c2f7a23de515510fc284b0ebe8))
* **recorder:** count a pick's matches with the runner's find ([6ccd9c9](https://github.com/doc-detective/doc-detective/commit/6ccd9c97d5da199243e923217e969453786f6a4e))
* **recorder:** describe browser pages as the inspector's element tree ([6b9bf4a](https://github.com/doc-detective/doc-detective/commit/6b9bf4a6301cadd6265269ca5dc22b959c084a2b))
* **recorder:** edit a picked element's step before trying or adding it ([15f7c38](https://github.com/doc-detective/doc-detective/commit/15f7c380caec9ee7b3706ead53ca60942db86371))
* **recorder:** forward /api/inspect to an inspect session ([e77b544](https://github.com/doc-detective/doc-detective/commit/e77b544d229754835eea477e07415ec5368e5333))
* **recorder:** give each later password field its own variable ([04eedf7](https://github.com/doc-detective/doc-detective/commit/04eedf7d5b5387c1ceede6e6525a50f868088bf3))
* **recorder:** inspect surfaces from the recorder window ([2fbc5cc](https://github.com/doc-detective/doc-detective/commit/2fbc5cc4f904af7ba2a7e9fa5b40cdc959acaf60))
* **recorder:** map app page source onto the inspector's element tree ([056af39](https://github.com/doc-detective/doc-detective/commit/056af39461a3c44b414c690008dbcc4a81dfc413))
* **recorder:** offer arrow, badge, and text annotations for a picked element ([4718362](https://github.com/doc-detective/doc-detective/commit/47183628fca4c7e77733605d8e92956a85e70e58))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** one-column Recorder window with an element panel ([8b446ff](https://github.com/doc-detective/doc-detective/commit/8b446ff54aaa09b138ac5fad9aad9df23b7afa94))
* **recorder:** open More actions in the shared action picker ([a69b375](https://github.com/doc-detective/doc-detective/commit/a69b375a04754b5a22d88b28b121788762bf5d3f))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** rate app locators and disable browser-only actions on apps ([73c6a24](https://github.com/doc-detective/doc-detective/commit/73c6a24e024847b503bd99928dfea07940fc696b))
* **recorder:** record Android swipes and typing that lands before the first refresh ([759e830](https://github.com/doc-detective/doc-detective/commit/759e830f821239b05cad1061e5db37451f6d481d))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** report inspect mode, surfaces, and screenshots to the window ([fb0b2ea](https://github.com/doc-detective/doc-detective/commit/fb0b2eaa8ca48667232dc2160f976fc8b2ccc0a9))
* **recorder:** run a step on the page for the Recorder window ([28fe376](https://github.com/doc-detective/doc-detective/commit/28fe37646ff1be750b0c2875a44bc1bdb80b87a4))
* **recorder:** run the macOS helper and map its start failures ([058f862](https://github.com/doc-detective/doc-detective/commit/058f86236f84da3d51bd3ddc523c0a4f79a1d370))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))
* **recorder:** start iOS simulator apps in the recorder's engine ([f11cf24](https://github.com/doc-detective/doc-detective/commit/f11cf244e7617601c0338d9630b4b9c09fc139da))
* **recorder:** turn native app events into recorder steps ([7f6dde3](https://github.com/doc-detective/doc-detective/commit/7f6dde37d69c9a442c27804f8592d0889ecd87ee))
* **record:** record Enter, Tab, and Escape in Windows and macOS apps ([a7b27ae](https://github.com/doc-detective/doc-detective/commit/a7b27ae8bd2fe7105e00b14b8f1702c4356f7024)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)
* **record:** record macOS apps and iOS simulator apps with --app ([85897d3](https://github.com/doc-detective/doc-detective/commit/85897d353e1fc2d9552b2005c4c47b691c1362ad))
* **record:** record windows apps and android emulator apps with --app ([23eca3f](https://github.com/doc-detective/doc-detective/commit/23eca3f42c447e8b373963c5f8cdf8f1161c37dd))
* **shard:** report `specKeys` and `runKey` in a shard's results ([ef3a1e4](https://github.com/doc-detective/doc-detective/commit/ef3a1e494f56ac08b9561b3b39b63fb709007e4e))
* **type:** press $DELETE$ and $BACKSPACE$ on macOS app surfaces ([5d3982a](https://github.com/doc-detective/doc-detective/commit/5d3982adb43fafa35c181a3cf22ff02c098b1eee))
* **type:** press Enter, Tab, and Escape on Windows and macOS app surfaces ([28421a9](https://github.com/doc-detective/doc-detective/commit/28421a9343a25b9e333e1aa4bde12468fd90b12c)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)

### Bug Fixes

* **app-surface:** find WebView elements and recorded XPaths in Android apps ([6e997f6](https://github.com/doc-detective/doc-detective/commit/6e997f675f793dd101ef2722c0a8ca000c39e2a9))
* **app-surface:** swipe Android pages from the center and wait out a find's timeout ([4f31315](https://github.com/doc-detective/doc-detective/commit/4f313159fc299e0a7ca39fcbaefebc57f56078e1))
* **app:** match app element text like web text (ADR 01275) ([46c4249](https://github.com/doc-detective/doc-detective/commit/46c4249f0372da8e2ac4ba4725c98ef9f8ff9247))
* **apps:** find an android element by resource-id through the id strategy ([de0dc28](https://github.com/doc-detective/doc-detective/commit/de0dc28617d3e8f05e3f9cd9dc5b84a616cfeb94))
* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([442bf92](https://github.com/doc-detective/doc-detective/commit/442bf9250d4df1267bb118bbb7fcb7ec9278b87c))
* **extension:** answer a failed storage write with an error ([1b1a986](https://github.com/doc-detective/doc-detective/commit/1b1a986ca7f4d93eba70e44bb90e3915871fbeaa))
* **extension:** ask before clearing without confirm(), and drain writes before Stop and Pick ([e87bb63](https://github.com/doc-detective/doc-detective/commit/e87bb63fb32aa30049dc07d8620bafc41aa5452b))
* **extension:** clear the draft only after the page confirms start ([cf465b8](https://github.com/doc-detective/doc-detective/commit/cf465b8e9ad3d07644f09a8865483c8b4a20006c))
* **extension:** keep the draft on a failed start, and report unsaved edits ([7598456](https://github.com/doc-detective/doc-detective/commit/759845628b99d8d9d5f9a616ed64b6725df96548))
* **extension:** keep the popup's edited test across reopening ([8741562](https://github.com/doc-detective/doc-detective/commit/87415624406032894448ebf0ecba6de08b59edd5))
* **extension:** report a rejected start, stop, or copy in the popup ([58e3550](https://github.com/doc-detective/doc-detective/commit/58e3550016904db4a4bc3cd30133909a3181e39b))
* **extension:** report start and storage failures, and lock edits while recording ([aafe60b](https://github.com/doc-detective/doc-detective/commit/aafe60b739a8439ec3c9c7128308c3b45aec836d))
* **extension:** start in one write, and keep the unsaved-edit warning beside errors ([78d8209](https://github.com/doc-detective/doc-detective/commit/78d8209ea3b629dee8215fccb12e8ab172611c24))
* **find:** look up a regex elementAria from Chrome's accessibility tree ([fda064e](https://github.com/doc-detective/doc-detective/commit/fda064e02aca70232019d8e7ce3da2a83cf66d31))
* **find:** look up exact elementAria and elementClass without scanning every element ([a65bc73](https://github.com/doc-detective/doc-detective/commit/a65bc73f4aece40e476bc341d9c818f6f9ff60d9))
* **find:** quote an id or test id that holds a double quote ([aed3f2c](https://github.com/doc-detective/doc-detective/commit/aed3f2c85713bd9a3f88d7c72fc51d4e0cc848fa))
* **inspect:** check every query pattern, and keep the stopped notice ([35d8a4d](https://github.com/doc-detective/doc-detective/commit/35d8a4d10d8be6e6d09d3afc98968c4f989a8d46))
* **inspect:** count --app's own startSurface as already run with --input ([ae9427a](https://github.com/doc-detective/doc-detective/commit/ae9427a82cbac692737deec801050c11691c62da))
* **inspect:** guard app teardown and tree platform, use async fs, stop enter wait ([657c727](https://github.com/doc-detective/doc-detective/commit/657c7270a6a8c9c8ea511f0c4d4578c92788bfed))
* **inspect:** ignore a byte order mark before the first --stdio request ([27cc1b3](https://github.com/doc-detective/doc-detective/commit/27cc1b3e45fd5b85dd88e87960c38d1891bbf6fb))
* **inspect:** keep --json and --quiet written before `inspect` ([c3e2d4a](https://github.com/doc-detective/doc-detective/commit/c3e2d4a60ac5bf4a5d7efec859733d7d2903d035))
* **inspect:** keep run state out of ready for a new test ([490c8b1](https://github.com/doc-detective/doc-detective/commit/490c8b15ca73f770a1c4f8fa26d715684bc2aa1b))
* **inspect:** keep stdout protocol-only under --stdio ([400ef52](https://github.com/doc-detective/doc-detective/commit/400ef5290bdc5ef1e56e482965860db41f154b1a))
* **inspect:** match app selectors in one walk and refuse a bad text pattern ([0d22a88](https://github.com/doc-detective/doc-detective/commit/0d22a886377b0f0a5ebb79e2fefcd2c73a4b4db3))
* **inspect:** never overwrite an --output that appears mid-session ([c6ae545](https://github.com/doc-detective/doc-detective/commit/c6ae5453fc434deae53977baa35c44a5e1403a5c))
* **inspect:** open Chrome for a goTo when no browser is open ([3233c3d](https://github.com/doc-detective/doc-detective/commit/3233c3d8a2bbbc35994051f2385da0d1ab2e7661))
* **inspect:** record no goTo for Chrome's blank page ([f2fde48](https://github.com/doc-detective/doc-detective/commit/f2fde484982e54e4945ddad28deb5eb1caa9c42b))
* **inspect:** refuse a query with no locator field ([f65ace5](https://github.com/doc-detective/doc-detective/commit/f65ace59273577e29ad24d4cd6fff1a9cbc60cfb))
* **inspect:** show the already-run startSurface in ready, and name file:// in the url help ([06146df](https://github.com/doc-detective/doc-detective/commit/06146df75de60e846d32abbaf042e4083f442191))
* **inspect:** write the --stdio BOM as an escape, and check do's title shape ([b6eb8b1](https://github.com/doc-detective/doc-detective/commit/b6eb8b17c86038f2d065eef1c557449800cca2dd))
* **merge:** check each spec's content digest, and widen the comparison warning ([c01e16f](https://github.com/doc-detective/doc-detective/commit/c01e16f2ac191a52a25afe777a1c8f463cf9af1a))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([1b1690b](https://github.com/doc-detective/doc-detective/commit/1b1690b04b294e261b85107ce8daf40cc47c4f71))
* **merge:** check shards by run identity and keep captures reachable ([0955b68](https://github.com/doc-detective/doc-detective/commit/0955b68d296f6c8deb3114985c8fc524753d8734))
* **merge:** don't name config in the different-runs message ([3e74dde](https://github.com/doc-detective/doc-detective/commit/3e74ddef6d8523239defb9abb160d2d8589fe800))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([226c829](https://github.com/doc-detective/doc-detective/commit/226c829b0969c4217cbacda88341bdc57c222f4a))
* **merge:** name read errors in words, and keep the comparison warning at error ([d163f02](https://github.com/doc-detective/doc-detective/commit/d163f02ccb2bb524a803dc180d26ea7244845d30))
* **merge:** name the cause when a results path can't be listed ([373f17f](https://github.com/doc-detective/doc-detective/commit/373f17fa6dbcbc2c4a9a1556e9afc4754070e685))
* **merge:** never take the merged `fixed` count below 0 ([94b76c5](https://github.com/doc-detective/doc-detective/commit/94b76c578d16b4700611a4fdcffad147a6ab74a2))
* **merge:** reserve the run folder exclusively, and tighten two checks ([ef846b7](https://github.com/doc-detective/doc-detective/commit/ef846b7256dbd4d8ba77b1de9f146d551fb5057f))
* **record:** clear a windows field that held text before typing ([aca334c](https://github.com/doc-detective/doc-detective/commit/aca334c9117cfd082ddf6ef60a8f01c4f0e2c843))
* **recorder:** ask before start recording clears the side panel's steps ([e783dd0](https://github.com/doc-detective/doc-detective/commit/e783dd045de7667df5a631ce1ddc8eb6a0a0f270))
* **recorder:** check locators of channel events, and honor a disabled fieldset ([4c21a55](https://github.com/doc-detective/doc-detective/commit/4c21a556e3ca3b910f1b8346c21725887f102c23))
* **recorder:** check locators of events that arrive during the last collection ([297a06c](https://github.com/doc-detective/doc-detective/commit/297a06caf20cf2da6fa517f0ced222266d43e009))
* **recorder:** clean up on sigterm and report an unreachable extension worker ([0995e67](https://github.com/doc-detective/doc-detective/commit/0995e6745a2ab122d91dbc808cf03a5e245417f9))
* **recorder:** close the recorder window when its setup fails ([93c81bc](https://github.com/doc-detective/doc-detective/commit/93c81bc5b72885cfe250dfbd8f890d14201fb259))
* **recorder:** compare token bytes, cap the request body, and catch handler errors ([7a2f0df](https://github.com/doc-detective/doc-detective/commit/7a2f0dfe226d30d19836f1b6213febd8b4533e89))
* **recorder:** copy the session's surface tags into the inspect editor's steps ([886df45](https://github.com/doc-detective/doc-detective/commit/886df452ac53e04f49911ebc7238bc395d268413))
* **recorder:** don't pair a new-tab link click with a later visit ([d27c09f](https://github.com/doc-detective/doc-detective/commit/d27c09f249bbfaf47bb5d0738985a675a1ae2955))
* **recorder:** don't promote a locator that matched two elements when the event happened ([58ed558](https://github.com/doc-detective/doc-detective/commit/58ed558b5edd6a59f8cbae01f82017df487621e3))
* **recorder:** don't record a Windows field's background changes as typing ([a00f106](https://github.com/doc-detective/doc-detective/commit/a00f106070d77b25cfa3cff391aa69b729b28ad9))
* **recorder:** drop a navigation only after a click or enter that navigates by itself ([278aa5a](https://github.com/doc-detective/doc-detective/commit/278aa5a2a9fb0abede524722dcf122ee0b6e1d93))
* **recorder:** drop a navigation only right after the click or enter that caused it ([b59d483](https://github.com/doc-detective/doc-detective/commit/b59d48328da2b5ab92476d003588c7eb7531c59a))
* **recorder:** drop a tap whose handling fails instead of crashing the android capture ([37ea0d7](https://github.com/doc-detective/doc-detective/commit/37ea0d70058d53f62ecd7a144a6accf5d78219f6))
* **recorder:** escape every regex metacharacter in the touchscreen grep ([14beb7d](https://github.com/doc-detective/doc-detective/commit/14beb7dc2b7222eb7e935b95298e5032b544c362))
* **recorder:** find a form's default button among image inputs too ([50c38f8](https://github.com/doc-detective/doc-detective/commit/50c38f8b0f48936ef21f65a7d3dd479dd2d6e83a))
* **recorder:** flush typing when a macOS app quits, and guard its target ([2629ab1](https://github.com/doc-detective/doc-detective/commit/2629ab142368cb9c145c790dbcfb7007ddea8144))
* **recorder:** give inspect screenshots a long-form temp path ([52ee9e1](https://github.com/doc-detective/doc-detective/commit/52ee9e14678daf2f17430fc61dca1e0188fc94fd))
* **recorder:** honor global flags, json output, and the no-overwrite promise ([6f33aca](https://github.com/doc-detective/doc-detective/commit/6f33acacec6b9b4dd3606dde2994d9582946ff57))
* **recorder:** keep a pick click from canceling a pending navigating click ([9920e72](https://github.com/doc-detective/doc-detective/commit/9920e722a9a5def4da78e51ed4fc1c6c14564f5b))
* **recorder:** keep an extension pick only from the tab it was asked of ([ea18449](https://github.com/doc-detective/doc-detective/commit/ea18449b48a3579e246e13f3945e105bf4d95449))
* **recorder:** keep card numbers out of picks and retry a covered Character Map ([35b1e80](https://github.com/doc-detective/doc-detective/commit/35b1e802be590bcf9e43f7a8d9daa4c0156c3456))
* **recorder:** keep events that arrive while the last locators are checked ([de45776](https://github.com/doc-detective/doc-detective/commit/de457769b2a9171b98ad6d876c8530f06381169e))
* **recorder:** keep every test's kept steps after the checklist ([dc5f91b](https://github.com/doc-detective/doc-detective/commit/dc5f91b3e7136053da1437a0c9c5bef3debb5dbf))
* **recorder:** keep recorded steps collapsed and widen the steps column ([fe9f178](https://github.com/doc-detective/doc-detective/commit/fe9f178e4b4fcd66f3dc40c2dff53ead6c16e3bd))
* **recorder:** keep sent events through a failed drain, and warn when steps may be lost ([990dfac](https://github.com/doc-detective/doc-detective/commit/990dfac7abebc5301d1c2cb71ce4bb41be96e454))
* **recorder:** keep the extension's event queue going after a failed storage write ([64575bb](https://github.com/doc-detective/doc-detective/commit/64575bb805d8a1b93ff686a57fc32f3bcf105e27))
* **recorder:** keep the space after the touchscreen path in the getevent grep ([a28f386](https://github.com/doc-detective/doc-detective/commit/a28f386a68f453c9784fcaf3aacf562dbc5f8fe9))
* **recorder:** keep the token out of the URL and refuse cross-origin API calls ([e12bdb1](https://github.com/doc-detective/doc-detective/commit/e12bdb1a4c20d330078b1165150cf921c826c460))
* **recorder:** locate by text only for interactive roles ([30627c0](https://github.com/doc-detective/doc-detective/commit/30627c0646d7b298ae39ca3bb38a6b4e7d295957))
* **recorder:** map real NovaWindows page source in the inspector tree ([f8b0d53](https://github.com/doc-detective/doc-detective/commit/f8b0d5313b42f4a4610e02e9aafb53e917f57e92))
* **recorder:** mask environment values in the record result line ([960ae85](https://github.com/doc-detective/doc-detective/commit/960ae85d73bdb7a8a42b64a58c2a9773ee1ae682))
* **recorder:** name the cause when an app's target or helper can't start ([5b03082](https://github.com/doc-detective/doc-detective/commit/5b030828576d72a696305d66c30e1098845397a3))
* **recorder:** never close an app the inspector didn't launch ([df4de13](https://github.com/doc-detective/doc-detective/commit/df4de13856a947b22cc6c944edcd39484eee2de6))
* **recorder:** parse a windows page source as a windows tree ([12d5e0c](https://github.com/doc-detective/doc-detective/commit/12d5e0cb4bf3bef1f32a5aa9402cf23561959aa5))
* **recorder:** re-check page locators in app recordings and keep a later Start ([84e59da](https://github.com/doc-detective/doc-detective/commit/84e59da137aa391563014c18600a68498491f7c6))
* **recorder:** read a negative `since` from the start of the events ([a342173](https://github.com/doc-detective/doc-detective/commit/a342173e6bef4122b43e03c0f8e890c9471c42af))
* **recorder:** read a windows field's value before keys and on blur ([8fda830](https://github.com/doc-detective/doc-detective/commit/8fda830d051c2083e4d32617711b284691748099))
* **recorder:** read the main display's touchscreen on api 34 emulators ([aa5747d](https://github.com/doc-detective/doc-detective/commit/aa5747d330a22a9eb19a74b56df06256fca98dbe))
* **recorder:** record a field a tap opened without delete keys ([9ed26ea](https://github.com/doc-detective/doc-detective/commit/9ed26ea7b09a89f1412d82bdaf5b440f77d4107a))
* **recorder:** record only the page's window, not the Recorder window ([d8fa2be](https://github.com/doc-detective/doc-detective/commit/d8fa2bed9803dd4e4c9e58499a05a059eedbeec2))
* **recorder:** record typing in card and one-time-code fields as a variable ([41bfc88](https://github.com/doc-detective/doc-detective/commit/41bfc881177c69a06104e598bc55c57f9a0746e9))
* **recorder:** refuse a touchscreen path that isn't a plain input device ([cf9eaba](https://github.com/doc-detective/doc-detective/commit/cf9eabadddc3a7bba0a9889d2d3ccd6fa07a6e88))
* **recorder:** replay field edits, keyboard focus, and address-bar visits faithfully ([620c4f0](https://github.com/doc-detective/doc-detective/commit/620c4f024307c37322e420cd5287413a5d61425a))
* **recorder:** retry a failed window check instead of ending the recording ([079f824](https://github.com/doc-detective/doc-detective/commit/079f8246fcfe7d1a15f3395de9e5f50d327b697c))
* **recorder:** run the window's first step only once the window is open ([fda14ef](https://github.com/doc-detective/doc-detective/commit/fda14ef12a89ff668d2dee5e25efe1c6c1ee2af2))
* **recorder:** save events still arriving after the last checks, and say they're unchecked ([29ac309](https://github.com/doc-detective/doc-detective/commit/29ac309219f64ab1092f831f37bff5eba9d8ecf4))
* **recorder:** send events over bidi, follow implicit submission, and retry the last drain ([f155950](https://github.com/doc-detective/doc-detective/commit/f1559500646fe06582bb133bf1e1e9cd0cc0fd3f))
* **recorder:** set a click or enter's navigates flag after the page's handlers run ([29937aa](https://github.com/doc-detective/doc-detective/commit/29937aa6c564524745826d4f0e6b188de22647fa))
* **recorder:** show the in-progress step and refresh the Inspect tab while recording ([83caf49](https://github.com/doc-detective/doc-detective/commit/83caf49a31dea145e92b83782c0b8aea2981ddcc))
* **recorder:** show the recording stopped in the recorder window ([de31ce1](https://github.com/doc-detective/doc-detective/commit/de31ce138db6eaae0f91c489e026a1ed966b5ee9))
* **recorder:** skip a channel message that isn't JSON ([27d9979](https://github.com/doc-detective/doc-detective/commit/27d99798146de83f4d74520d701dc2bb12d020fb))
* **recorder:** start the inspect window's editor from the kept steps ([99de387](https://github.com/doc-detective/doc-detective/commit/99de387ba412174f4da1deb35becd91b895a3688))
* **recorder:** stop polling and disable save once the spec is saved ([2b9be73](https://github.com/doc-detective/doc-detective/commit/2b9be73db8358a1a1f2a636c17fda215bfd56b80))
* **recorder:** trace page drain errors during an app recording ([a0b0db0](https://github.com/doc-detective/doc-detective/commit/a0b0db07cf57795fef3ed336638489f15bbcd101))
* **recorder:** type a recorded `$` as text, not a key token or variable ([d65c7fa](https://github.com/doc-detective/doc-detective/commit/d65c7fa558f9d0c3f5176d8b7cba78f0f377191d))
* **recorder:** wait longer before revoking a saved file's URL ([b596723](https://github.com/doc-detective/doc-detective/commit/b5967232277ed977df9ffb5914dd8c17d89a7087))
* **record:** exit after enter when stdin is a pipe that stays open ([0d82d85](https://github.com/doc-detective/doc-detective/commit/0d82d85095ee8baebdd67f86bc5df4103c848d26))
* **record:** keep watching a windows field when another window raises focus ([561e440](https://github.com/doc-detective/doc-detective/commit/561e4408aed0bebcfb0ce58dbe94d9b978dd3a8a))
* **record:** leave out keys a windows app's type step can't press ([e1f2a4d](https://github.com/doc-detective/doc-detective/commit/e1f2a4d0f31210e85742ebabbf07ac9d1e60158f))
* **record:** let a backlogged windows helper drain before stop kills it ([67bb9c6](https://github.com/doc-detective/doc-detective/commit/67bb9c66001fc7e835cb0c6146cec5347a36f76d))
* **record:** read a windows field's baseline as its focus event arrives ([166d3a4](https://github.com/doc-detective/doc-detective/commit/166d3a49834f7a11c9a8407bcfea60911c49984c))
* **record:** show the windows helper's own error when it can't start ([eb226c8](https://github.com/doc-detective/doc-detective/commit/eb226c8ef9dbb32cc2a1ecf35a62ab11eee0c623))
* **record:** wait for getevent to open the android touchscreen ([e1336df](https://github.com/doc-detective/doc-detective/commit/e1336dfce9905f7831255e17f799d86a3d4af51b))
* **runner:** read getRunner's Appium output so the session keeps answering ([3d3e104](https://github.com/doc-detective/doc-detective/commit/3d3e104c1ed6d2ca1686141882705b15c4e24a48))
* **runtime:** retry the toolchain install's final move while Windows holds the files ([#1189](https://github.com/doc-detective/doc-detective/issues/1189)) ([999f29e](https://github.com/doc-detective/doc-detective/commit/999f29e50ab3166d402686175854439f9dee4456))
* **runtime:** send installer progress to stderr so JIT installs keep stdout clean ([#1190](https://github.com/doc-detective/doc-detective/issues/1190)) ([947c1d1](https://github.com/doc-detective/doc-detective/commit/947c1d11c66a4d31464a22e5728f04f85379f9c9))
* **shard:** break a remote spec's tie on its download name ([62fbfc9](https://github.com/doc-detective/doc-detective/commit/62fbfc9db45bfcdde5972ddf80c734590d8b3a5b))
* **shard:** cut a URL's query without a backtracking regex ([3b61073](https://github.com/doc-detective/doc-detective/commit/3b61073451fde2a2fafd8adefdb0eff69e1ea7db))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([f2fc9c8](https://github.com/doc-detective/doc-detective/commit/f2fc9c8bc8aa6889a12dacb29bb4621bbfff5282))
* **shard:** keep `shard` in results when filters leave no specs ([300e83f](https://github.com/doc-detective/doc-detective/commit/300e83f39c8f1d11894050d836b7e69f0a33841c))
* **shard:** keep a setup-only dry-run plan's specs ([e11d1c5](https://github.com/doc-detective/doc-detective/commit/e11d1c52ec5c0cb498460d8ccc528cbee49474db))
* **shard:** keep the download map through a pre-resolved merge ([ba1ae30](https://github.com/doc-detective/doc-detective/commit/ba1ae30b10a3b333356bf701fea3bb067b4e8633))
* **shard:** keep URL credentials and query out of remote spec IDs ([e7f7632](https://github.com/doc-detective/doc-detective/commit/e7f763234ec87a164a7db976be06832c118afb4a))
* **shard:** key specs by their own file and fold content into `runKey` ([baa133d](https://github.com/doc-detective/doc-detective/commit/baa133d94bbfbeb99d167b38209cd0ef81fef7fd))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([1c8582b](https://github.com/doc-detective/doc-detective/commit/1c8582b2e039e69cf401627c1bdd1689c375cf1a))
* **shard:** refuse a --shard index with leading zeros at the flag ([85844a9](https://github.com/doc-detective/doc-detective/commit/85844a959fadac1babc43a16cbbc077563055bdd))
* **shard:** regenerate references and address review ([8546223](https://github.com/doc-detective/doc-detective/commit/85462234bba533b24c34a2e325dd387edceabcfb))
* **shard:** reject shard numbers past the safe-integer range ([f3b9a1b](https://github.com/doc-detective/doc-detective/commit/f3b9a1be2288b5c3dc9b981c21b06df15eed93c7))
* **shard:** shard before the runtime preflight ([ff52faf](https://github.com/doc-detective/doc-detective/commit/ff52fafdbc9777f18fac1511520216e619447491))
* **shard:** skip browser detection for an empty API shard ([8318fc1](https://github.com/doc-detective/doc-detective/commit/8318fc12e03c6c97761fffd2828aac32013a502a))
* **shard:** skip the running line when the run has no main specs ([e87d698](https://github.com/doc-detective/doc-detective/commit/e87d69801b507de2f0f0e4d86baa3aa07c362444))
* **shard:** tell remote specs apart by query, and digest the parsed text ([4119746](https://github.com/doc-detective/doc-detective/commit/4119746297c42ddc3067278d5fd8eee58edcaa04))
* **surfaces:** read iOS ids from `name`, count exact matches first, and report page-source errors ([3f84308](https://github.com/doc-detective/doc-detective/commit/3f843081963ccd492ded96193c76cc242e59bdc8))
* **type:** press $DELETE$ and $BACKSPACE$ on windows app surfaces ([6d06523](https://github.com/doc-detective/doc-detective/commit/6d06523f56d44ab4fcd45e62a81651cb7c4fc0a0))

### Performance Improvements

* **record:** send only new events on each recorder poll ([424a344](https://github.com/doc-detective/doc-detective/commit/424a344d88b80aa7d4f293cc777bcb80b1e3a465))

## [5.15.0-recorder.3](https://github.com/doc-detective/doc-detective/compare/v5.15.0-recorder.2...v5.15.0-recorder.3) (2026-12-12)

### Features

* **record:** record Enter, Tab, and Escape in Windows and macOS apps ([a7b27ae](https://github.com/doc-detective/doc-detective/commit/a7b27ae8bd2fe7105e00b14b8f1702c4356f7024)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)
* **type:** press Enter, Tab, and Escape on Windows and macOS app surfaces ([28421a9](https://github.com/doc-detective/doc-detective/commit/28421a9343a25b9e333e1aa4bde12468fd90b12c)), closes [#1216](https://github.com/doc-detective/doc-detective/issues/1216)

## [5.15.0-recorder.2](https://github.com/doc-detective/doc-detective/compare/v5.15.0-recorder.1...v5.15.0-recorder.2) (2026-12-12)

### Features

* **editor:** add <dd-step-form> for editing one step ([8fb4848](https://github.com/doc-detective/doc-detective/commit/8fb4848661b5a26f8e2440a5b916ad0e878b1d53))
* **editor:** draw annotations as forms with a Type switch, and share the action picker ([33341ac](https://github.com/doc-detective/doc-detective/commit/33341ac560bdcb32044bad1c644ad7ced54a61f7))
* **editor:** export rateLocator, and add step targets and the action catalog ([3b1255a](https://github.com/doc-detective/doc-detective/commit/3b1255a7f299313673cf8db29501a963aec64f35))
* **editor:** number step rows, add a step menu and an action picker ([0b3a5ac](https://github.com/doc-detective/doc-detective/commit/0b3a5acede4f6406699ea5e8f98c02b0f675ea72))
* **record:** add --stdio and remove the inspect command ([15fc526](https://github.com/doc-detective/doc-detective/commit/15fc52699d6452bb3fc81f50865f991568bcab9f))
* **recorder:** add the macOS app recorder helper and build it on first use ([c05b2f7](https://github.com/doc-detective/doc-detective/commit/c05b2f7937dd07c22a8432400082078b0fd831fe))
* **recorder:** capture taps and typing on iOS simulators ([68b0099](https://github.com/doc-detective/doc-detective/commit/68b0099d5cf849b4ab6f9867a7f6648b80bf4183))
* **recorder:** edit a picked element's step before trying or adding it ([15f7c38](https://github.com/doc-detective/doc-detective/commit/15f7c380caec9ee7b3706ead53ca60942db86371))
* **recorder:** offer arrow, badge, and text annotations for a picked element ([4718362](https://github.com/doc-detective/doc-detective/commit/47183628fca4c7e77733605d8e92956a85e70e58))
* **recorder:** one-column Recorder window with an element panel ([8b446ff](https://github.com/doc-detective/doc-detective/commit/8b446ff54aaa09b138ac5fad9aad9df23b7afa94))
* **recorder:** open More actions in the shared action picker ([a69b375](https://github.com/doc-detective/doc-detective/commit/a69b375a04754b5a22d88b28b121788762bf5d3f))
* **recorder:** run a step on the page for the Recorder window ([28fe376](https://github.com/doc-detective/doc-detective/commit/28fe37646ff1be750b0c2875a44bc1bdb80b87a4))
* **recorder:** run the macOS helper and map its start failures ([058f862](https://github.com/doc-detective/doc-detective/commit/058f86236f84da3d51bd3ddc523c0a4f79a1d370))
* **recorder:** start iOS simulator apps in the recorder's engine ([f11cf24](https://github.com/doc-detective/doc-detective/commit/f11cf244e7617601c0338d9630b4b9c09fc139da))
* **record:** record macOS apps and iOS simulator apps with --app ([85897d3](https://github.com/doc-detective/doc-detective/commit/85897d353e1fc2d9552b2005c4c47b691c1362ad))
* **type:** press $DELETE$ and $BACKSPACE$ on macOS app surfaces ([5d3982a](https://github.com/doc-detective/doc-detective/commit/5d3982adb43fafa35c181a3cf22ff02c098b1eee))

### Bug Fixes

* **recorder:** flush typing when a macOS app quits, and guard its target ([2629ab1](https://github.com/doc-detective/doc-detective/commit/2629ab142368cb9c145c790dbcfb7007ddea8144))
* **recorder:** trace page drain errors during an app recording ([a0b0db0](https://github.com/doc-detective/doc-detective/commit/a0b0db07cf57795fef3ed336638489f15bbcd101))

## [5.15.0-recorder-window-redesign.1](https://github.com/doc-detective/doc-detective/compare/v5.14.0...v5.15.0-recorder-window-redesign.1) (2026-12-12)

### Features

* **cli:** add --shard <index/total> ([6b83658](https://github.com/doc-detective/doc-detective/commit/6b8365896420c6c7b31c70164e1419ea98c78de7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([e2a1fd5](https://github.com/doc-detective/doc-detective/commit/e2a1fd565349150e67684b9f828a0f44bb56ef8d))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([12a6a5d](https://github.com/doc-detective/doc-detective/commit/12a6a5d14cf33902a9d03d0c85b38043b8b3bd30))
* **common:** add `shard` to config_v3 and report_v3 ([590ec29](https://github.com/doc-detective/doc-detective/commit/590ec293d791f7b1a0f40648956429d7bb73173c))
* **common:** add `shards` and per-spec `shardIndex` to results ([5e39899](https://github.com/doc-detective/doc-detective/commit/5e398992ec77f0589f14b5f33b1219346f12b5f7))
* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **core:** add mergeShardResults to combine a shard set's results ([0868ace](https://github.com/doc-detective/doc-detective/commit/0868ace631878f8fb8378034b19bafffdca1aa2f))
* **core:** add shard partition helpers ([b06e752](https://github.com/doc-detective/doc-detective/commit/b06e752be9b8679a264e1c5a08f03e962cc46536))
* **core:** run only this shard's slice with `shard` ([5bd5e3f](https://github.com/doc-detective/doc-detective/commit/5bd5e3f5d84254d83f00f3858f4c381b1c98f221))
* **editor:** export rateLocator, and add step targets and the action catalog ([3b1255a](https://github.com/doc-detective/doc-detective/commit/3b1255a7f299313673cf8db29501a963aec64f35))
* **editor:** number step rows, add a step menu and an action picker ([0b3a5ac](https://github.com/doc-detective/doc-detective/commit/0b3a5acede4f6406699ea5e8f98c02b0f675ea72))
* **editor:** theme the test editor with --dd-editor-* properties and dark defaults ([d4f200f](https://github.com/doc-detective/doc-detective/commit/d4f200fbbddab1ddd799344dc527aecc2809824a))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **inspect:** count query and suggest matches with the runner's find ([fb4ee50](https://github.com/doc-detective/doc-detective/commit/fb4ee506125c6351d1ec1a71cf08c55a332e147b))
* **inspect:** keep record's password variable, not the password, in kept type steps ([5ef926a](https://github.com/doc-detective/doc-detective/commit/5ef926a95e8d6f42a527226b62f9dec04d9f7f2e))
* **inspect:** return the page's url and title from do ([50fe7eb](https://github.com/doc-detective/doc-detective/commit/50fe7eb39f942fc40611e9eb3979dd174b388494))
* **inspect:** start android apps on emulators through the runner's preflight ([cbbf513](https://github.com/doc-detective/doc-detective/commit/cbbf51354fa02db88468b93c3eaa6344980bfc1f))
* **merge:** refuse shards that ran with different configs ([afde17c](https://github.com/doc-detective/doc-detective/commit/afde17c095c5b9aa77974a00560bfa1836fdc65e))
* **record:** add --stdio and remove the inspect command ([15fc526](https://github.com/doc-detective/doc-detective/commit/15fc52699d6452bb3fc81f50865f991568bcab9f))
* **record:** add the windows accessibility recorder helper ([24cd6b7](https://github.com/doc-detective/doc-detective/commit/24cd6b71fe26daeea85f8ea8a59d4e438d9f1a1d))
* **record:** capture taps and typing on android emulators ([14204f4](https://github.com/doc-detective/doc-detective/commit/14204f4e40f56846153862ea71095eb3b22627e2))
* **recorder:** add the doc-detective inspect command ([d063d9a](https://github.com/doc-detective/doc-detective/commit/d063d9a947399421eda44a8b6efd2ecce2915c67))
* **recorder:** add the inspector engine over the runner's runStep ([ff25ee7](https://github.com/doc-detective/doc-detective/commit/ff25ee78c6f58de4b3b88190f8baff02a774296b))
* **recorder:** add the inspector's json-lines stdio transport ([2e20bd3](https://github.com/doc-detective/doc-detective/commit/2e20bd37a07c67b612522e54d0572a0949c27564))
* **recorder:** add the inspector's session core for every inspect op ([ee0e80b](https://github.com/doc-detective/doc-detective/commit/ee0e80b9288f7e6bc33f581f425ed44eed4d8f9e))
* **recorder:** choose recorded locators with the runner's find ([f0872a3](https://github.com/doc-detective/doc-detective/commit/f0872a3f4fb566c2f7a23de515510fc284b0ebe8))
* **recorder:** count a pick's matches with the runner's find ([6ccd9c9](https://github.com/doc-detective/doc-detective/commit/6ccd9c97d5da199243e923217e969453786f6a4e))
* **recorder:** describe browser pages as the inspector's element tree ([6b9bf4a](https://github.com/doc-detective/doc-detective/commit/6b9bf4a6301cadd6265269ca5dc22b959c084a2b))
* **recorder:** forward /api/inspect to an inspect session ([e77b544](https://github.com/doc-detective/doc-detective/commit/e77b544d229754835eea477e07415ec5368e5333))
* **recorder:** give each later password field its own variable ([04eedf7](https://github.com/doc-detective/doc-detective/commit/04eedf7d5b5387c1ceede6e6525a50f868088bf3))
* **recorder:** inspect surfaces from the recorder window ([2fbc5cc](https://github.com/doc-detective/doc-detective/commit/2fbc5cc4f904af7ba2a7e9fa5b40cdc959acaf60))
* **recorder:** map app page source onto the inspector's element tree ([056af39](https://github.com/doc-detective/doc-detective/commit/056af39461a3c44b414c690008dbcc4a81dfc413))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** one-column Recorder window with an element panel ([8b446ff](https://github.com/doc-detective/doc-detective/commit/8b446ff54aaa09b138ac5fad9aad9df23b7afa94))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** rate app locators and disable browser-only actions on apps ([73c6a24](https://github.com/doc-detective/doc-detective/commit/73c6a24e024847b503bd99928dfea07940fc696b))
* **recorder:** record Android swipes and typing that lands before the first refresh ([759e830](https://github.com/doc-detective/doc-detective/commit/759e830f821239b05cad1061e5db37451f6d481d))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** report inspect mode, surfaces, and screenshots to the window ([fb0b2ea](https://github.com/doc-detective/doc-detective/commit/fb0b2eaa8ca48667232dc2160f976fc8b2ccc0a9))
* **recorder:** run a step on the page for the Recorder window ([28fe376](https://github.com/doc-detective/doc-detective/commit/28fe37646ff1be750b0c2875a44bc1bdb80b87a4))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))
* **recorder:** turn native app events into recorder steps ([7f6dde3](https://github.com/doc-detective/doc-detective/commit/7f6dde37d69c9a442c27804f8592d0889ecd87ee))
* **record:** record windows apps and android emulator apps with --app ([23eca3f](https://github.com/doc-detective/doc-detective/commit/23eca3f42c447e8b373963c5f8cdf8f1161c37dd))
* **shard:** report `specKeys` and `runKey` in a shard's results ([ef3a1e4](https://github.com/doc-detective/doc-detective/commit/ef3a1e494f56ac08b9561b3b39b63fb709007e4e))

### Bug Fixes

* **app-surface:** find WebView elements and recorded XPaths in Android apps ([6e997f6](https://github.com/doc-detective/doc-detective/commit/6e997f675f793dd101ef2722c0a8ca000c39e2a9))
* **app-surface:** swipe Android pages from the center and wait out a find's timeout ([4f31315](https://github.com/doc-detective/doc-detective/commit/4f313159fc299e0a7ca39fcbaefebc57f56078e1))
* **app:** match app element text like web text (ADR 01275) ([46c4249](https://github.com/doc-detective/doc-detective/commit/46c4249f0372da8e2ac4ba4725c98ef9f8ff9247))
* **apps:** find an android element by resource-id through the id strategy ([de0dc28](https://github.com/doc-detective/doc-detective/commit/de0dc28617d3e8f05e3f9cd9dc5b84a616cfeb94))
* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([442bf92](https://github.com/doc-detective/doc-detective/commit/442bf9250d4df1267bb118bbb7fcb7ec9278b87c))
* **extension:** answer a failed storage write with an error ([1b1a986](https://github.com/doc-detective/doc-detective/commit/1b1a986ca7f4d93eba70e44bb90e3915871fbeaa))
* **extension:** ask before clearing without confirm(), and drain writes before Stop and Pick ([e87bb63](https://github.com/doc-detective/doc-detective/commit/e87bb63fb32aa30049dc07d8620bafc41aa5452b))
* **extension:** clear the draft only after the page confirms start ([cf465b8](https://github.com/doc-detective/doc-detective/commit/cf465b8e9ad3d07644f09a8865483c8b4a20006c))
* **extension:** keep the draft on a failed start, and report unsaved edits ([7598456](https://github.com/doc-detective/doc-detective/commit/759845628b99d8d9d5f9a616ed64b6725df96548))
* **extension:** keep the popup's edited test across reopening ([8741562](https://github.com/doc-detective/doc-detective/commit/87415624406032894448ebf0ecba6de08b59edd5))
* **extension:** report a rejected start, stop, or copy in the popup ([58e3550](https://github.com/doc-detective/doc-detective/commit/58e3550016904db4a4bc3cd30133909a3181e39b))
* **extension:** report start and storage failures, and lock edits while recording ([aafe60b](https://github.com/doc-detective/doc-detective/commit/aafe60b739a8439ec3c9c7128308c3b45aec836d))
* **extension:** start in one write, and keep the unsaved-edit warning beside errors ([78d8209](https://github.com/doc-detective/doc-detective/commit/78d8209ea3b629dee8215fccb12e8ab172611c24))
* **find:** look up a regex elementAria from Chrome's accessibility tree ([fda064e](https://github.com/doc-detective/doc-detective/commit/fda064e02aca70232019d8e7ce3da2a83cf66d31))
* **find:** look up exact elementAria and elementClass without scanning every element ([a65bc73](https://github.com/doc-detective/doc-detective/commit/a65bc73f4aece40e476bc341d9c818f6f9ff60d9))
* **find:** quote an id or test id that holds a double quote ([aed3f2c](https://github.com/doc-detective/doc-detective/commit/aed3f2c85713bd9a3f88d7c72fc51d4e0cc848fa))
* **inspect:** check every query pattern, and keep the stopped notice ([35d8a4d](https://github.com/doc-detective/doc-detective/commit/35d8a4d10d8be6e6d09d3afc98968c4f989a8d46))
* **inspect:** guard app teardown and tree platform, use async fs, stop enter wait ([657c727](https://github.com/doc-detective/doc-detective/commit/657c7270a6a8c9c8ea511f0c4d4578c92788bfed))
* **inspect:** ignore a byte order mark before the first --stdio request ([27cc1b3](https://github.com/doc-detective/doc-detective/commit/27cc1b3e45fd5b85dd88e87960c38d1891bbf6fb))
* **inspect:** keep --json and --quiet written before `inspect` ([c3e2d4a](https://github.com/doc-detective/doc-detective/commit/c3e2d4a60ac5bf4a5d7efec859733d7d2903d035))
* **inspect:** keep stdout protocol-only under --stdio ([400ef52](https://github.com/doc-detective/doc-detective/commit/400ef5290bdc5ef1e56e482965860db41f154b1a))
* **inspect:** match app selectors in one walk and refuse a bad text pattern ([0d22a88](https://github.com/doc-detective/doc-detective/commit/0d22a886377b0f0a5ebb79e2fefcd2c73a4b4db3))
* **inspect:** never overwrite an --output that appears mid-session ([c6ae545](https://github.com/doc-detective/doc-detective/commit/c6ae5453fc434deae53977baa35c44a5e1403a5c))
* **inspect:** refuse a query with no locator field ([f65ace5](https://github.com/doc-detective/doc-detective/commit/f65ace59273577e29ad24d4cd6fff1a9cbc60cfb))
* **inspect:** write the --stdio BOM as an escape, and check do's title shape ([b6eb8b1](https://github.com/doc-detective/doc-detective/commit/b6eb8b17c86038f2d065eef1c557449800cca2dd))
* **merge:** check each spec's content digest, and widen the comparison warning ([c01e16f](https://github.com/doc-detective/doc-detective/commit/c01e16f2ac191a52a25afe777a1c8f463cf9af1a))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([1b1690b](https://github.com/doc-detective/doc-detective/commit/1b1690b04b294e261b85107ce8daf40cc47c4f71))
* **merge:** check shards by run identity and keep captures reachable ([0955b68](https://github.com/doc-detective/doc-detective/commit/0955b68d296f6c8deb3114985c8fc524753d8734))
* **merge:** don't name config in the different-runs message ([3e74dde](https://github.com/doc-detective/doc-detective/commit/3e74ddef6d8523239defb9abb160d2d8589fe800))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([226c829](https://github.com/doc-detective/doc-detective/commit/226c829b0969c4217cbacda88341bdc57c222f4a))
* **merge:** name read errors in words, and keep the comparison warning at error ([d163f02](https://github.com/doc-detective/doc-detective/commit/d163f02ccb2bb524a803dc180d26ea7244845d30))
* **merge:** name the cause when a results path can't be listed ([373f17f](https://github.com/doc-detective/doc-detective/commit/373f17fa6dbcbc2c4a9a1556e9afc4754070e685))
* **merge:** never take the merged `fixed` count below 0 ([94b76c5](https://github.com/doc-detective/doc-detective/commit/94b76c578d16b4700611a4fdcffad147a6ab74a2))
* **merge:** reserve the run folder exclusively, and tighten two checks ([ef846b7](https://github.com/doc-detective/doc-detective/commit/ef846b7256dbd4d8ba77b1de9f146d551fb5057f))
* **record:** clear a windows field that held text before typing ([aca334c](https://github.com/doc-detective/doc-detective/commit/aca334c9117cfd082ddf6ef60a8f01c4f0e2c843))
* **recorder:** ask before start recording clears the side panel's steps ([e783dd0](https://github.com/doc-detective/doc-detective/commit/e783dd045de7667df5a631ce1ddc8eb6a0a0f270))
* **recorder:** check locators of channel events, and honor a disabled fieldset ([4c21a55](https://github.com/doc-detective/doc-detective/commit/4c21a556e3ca3b910f1b8346c21725887f102c23))
* **recorder:** check locators of events that arrive during the last collection ([297a06c](https://github.com/doc-detective/doc-detective/commit/297a06caf20cf2da6fa517f0ced222266d43e009))
* **recorder:** clean up on sigterm and report an unreachable extension worker ([0995e67](https://github.com/doc-detective/doc-detective/commit/0995e6745a2ab122d91dbc808cf03a5e245417f9))
* **recorder:** close the recorder window when its setup fails ([93c81bc](https://github.com/doc-detective/doc-detective/commit/93c81bc5b72885cfe250dfbd8f890d14201fb259))
* **recorder:** compare token bytes, cap the request body, and catch handler errors ([7a2f0df](https://github.com/doc-detective/doc-detective/commit/7a2f0dfe226d30d19836f1b6213febd8b4533e89))
* **recorder:** copy the session's surface tags into the inspect editor's steps ([886df45](https://github.com/doc-detective/doc-detective/commit/886df452ac53e04f49911ebc7238bc395d268413))
* **recorder:** don't promote a locator that matched two elements when the event happened ([58ed558](https://github.com/doc-detective/doc-detective/commit/58ed558b5edd6a59f8cbae01f82017df487621e3))
* **recorder:** don't record a Windows field's background changes as typing ([a00f106](https://github.com/doc-detective/doc-detective/commit/a00f106070d77b25cfa3cff391aa69b729b28ad9))
* **recorder:** drop a navigation only after a click or enter that navigates by itself ([278aa5a](https://github.com/doc-detective/doc-detective/commit/278aa5a2a9fb0abede524722dcf122ee0b6e1d93))
* **recorder:** drop a navigation only right after the click or enter that caused it ([b59d483](https://github.com/doc-detective/doc-detective/commit/b59d48328da2b5ab92476d003588c7eb7531c59a))
* **recorder:** drop a tap whose handling fails instead of crashing the android capture ([37ea0d7](https://github.com/doc-detective/doc-detective/commit/37ea0d70058d53f62ecd7a144a6accf5d78219f6))
* **recorder:** escape every regex metacharacter in the touchscreen grep ([14beb7d](https://github.com/doc-detective/doc-detective/commit/14beb7dc2b7222eb7e935b95298e5032b544c362))
* **recorder:** find a form's default button among image inputs too ([50c38f8](https://github.com/doc-detective/doc-detective/commit/50c38f8b0f48936ef21f65a7d3dd479dd2d6e83a))
* **recorder:** give inspect screenshots a long-form temp path ([52ee9e1](https://github.com/doc-detective/doc-detective/commit/52ee9e14678daf2f17430fc61dca1e0188fc94fd))
* **recorder:** honor global flags, json output, and the no-overwrite promise ([6f33aca](https://github.com/doc-detective/doc-detective/commit/6f33acacec6b9b4dd3606dde2994d9582946ff57))
* **recorder:** keep a pick click from canceling a pending navigating click ([9920e72](https://github.com/doc-detective/doc-detective/commit/9920e722a9a5def4da78e51ed4fc1c6c14564f5b))
* **recorder:** keep events that arrive while the last locators are checked ([de45776](https://github.com/doc-detective/doc-detective/commit/de457769b2a9171b98ad6d876c8530f06381169e))
* **recorder:** keep every test's kept steps after the checklist ([dc5f91b](https://github.com/doc-detective/doc-detective/commit/dc5f91b3e7136053da1437a0c9c5bef3debb5dbf))
* **recorder:** keep recorded steps collapsed and widen the steps column ([fe9f178](https://github.com/doc-detective/doc-detective/commit/fe9f178e4b4fcd66f3dc40c2dff53ead6c16e3bd))
* **recorder:** keep sent events through a failed drain, and warn when steps may be lost ([990dfac](https://github.com/doc-detective/doc-detective/commit/990dfac7abebc5301d1c2cb71ce4bb41be96e454))
* **recorder:** keep the extension's event queue going after a failed storage write ([64575bb](https://github.com/doc-detective/doc-detective/commit/64575bb805d8a1b93ff686a57fc32f3bcf105e27))
* **recorder:** keep the space after the touchscreen path in the getevent grep ([a28f386](https://github.com/doc-detective/doc-detective/commit/a28f386a68f453c9784fcaf3aacf562dbc5f8fe9))
* **recorder:** keep the token out of the URL and refuse cross-origin API calls ([e12bdb1](https://github.com/doc-detective/doc-detective/commit/e12bdb1a4c20d330078b1165150cf921c826c460))
* **recorder:** locate by text only for interactive roles ([30627c0](https://github.com/doc-detective/doc-detective/commit/30627c0646d7b298ae39ca3bb38a6b4e7d295957))
* **recorder:** map real NovaWindows page source in the inspector tree ([f8b0d53](https://github.com/doc-detective/doc-detective/commit/f8b0d5313b42f4a4610e02e9aafb53e917f57e92))
* **recorder:** mask environment values in the record result line ([960ae85](https://github.com/doc-detective/doc-detective/commit/960ae85d73bdb7a8a42b64a58c2a9773ee1ae682))
* **recorder:** name the cause when an app's target or helper can't start ([5b03082](https://github.com/doc-detective/doc-detective/commit/5b030828576d72a696305d66c30e1098845397a3))
* **recorder:** never close an app the inspector didn't launch ([df4de13](https://github.com/doc-detective/doc-detective/commit/df4de13856a947b22cc6c944edcd39484eee2de6))
* **recorder:** parse a windows page source as a windows tree ([12d5e0c](https://github.com/doc-detective/doc-detective/commit/12d5e0cb4bf3bef1f32a5aa9402cf23561959aa5))
* **recorder:** re-check page locators in app recordings and keep a later Start ([84e59da](https://github.com/doc-detective/doc-detective/commit/84e59da137aa391563014c18600a68498491f7c6))
* **recorder:** read a negative `since` from the start of the events ([a342173](https://github.com/doc-detective/doc-detective/commit/a342173e6bef4122b43e03c0f8e890c9471c42af))
* **recorder:** read a windows field's value before keys and on blur ([8fda830](https://github.com/doc-detective/doc-detective/commit/8fda830d051c2083e4d32617711b284691748099))
* **recorder:** read the main display's touchscreen on api 34 emulators ([aa5747d](https://github.com/doc-detective/doc-detective/commit/aa5747d330a22a9eb19a74b56df06256fca98dbe))
* **recorder:** record a field a tap opened without delete keys ([9ed26ea](https://github.com/doc-detective/doc-detective/commit/9ed26ea7b09a89f1412d82bdaf5b440f77d4107a))
* **recorder:** record only the page's window, not the Recorder window ([d8fa2be](https://github.com/doc-detective/doc-detective/commit/d8fa2bed9803dd4e4c9e58499a05a059eedbeec2))
* **recorder:** refuse a touchscreen path that isn't a plain input device ([cf9eaba](https://github.com/doc-detective/doc-detective/commit/cf9eabadddc3a7bba0a9889d2d3ccd6fa07a6e88))
* **recorder:** replay field edits, keyboard focus, and address-bar visits faithfully ([620c4f0](https://github.com/doc-detective/doc-detective/commit/620c4f024307c37322e420cd5287413a5d61425a))
* **recorder:** retry a failed window check instead of ending the recording ([079f824](https://github.com/doc-detective/doc-detective/commit/079f8246fcfe7d1a15f3395de9e5f50d327b697c))
* **recorder:** save events still arriving after the last checks, and say they're unchecked ([29ac309](https://github.com/doc-detective/doc-detective/commit/29ac309219f64ab1092f831f37bff5eba9d8ecf4))
* **recorder:** send events over bidi, follow implicit submission, and retry the last drain ([f155950](https://github.com/doc-detective/doc-detective/commit/f1559500646fe06582bb133bf1e1e9cd0cc0fd3f))
* **recorder:** set a click or enter's navigates flag after the page's handlers run ([29937aa](https://github.com/doc-detective/doc-detective/commit/29937aa6c564524745826d4f0e6b188de22647fa))
* **recorder:** show the in-progress step and refresh the Inspect tab while recording ([83caf49](https://github.com/doc-detective/doc-detective/commit/83caf49a31dea145e92b83782c0b8aea2981ddcc))
* **recorder:** show the recording stopped in the recorder window ([de31ce1](https://github.com/doc-detective/doc-detective/commit/de31ce138db6eaae0f91c489e026a1ed966b5ee9))
* **recorder:** skip a channel message that isn't JSON ([27d9979](https://github.com/doc-detective/doc-detective/commit/27d99798146de83f4d74520d701dc2bb12d020fb))
* **recorder:** start the inspect window's editor from the kept steps ([99de387](https://github.com/doc-detective/doc-detective/commit/99de387ba412174f4da1deb35becd91b895a3688))
* **recorder:** stop polling and disable save once the spec is saved ([2b9be73](https://github.com/doc-detective/doc-detective/commit/2b9be73db8358a1a1f2a636c17fda215bfd56b80))
* **recorder:** trace page drain errors during an app recording ([a0b0db0](https://github.com/doc-detective/doc-detective/commit/a0b0db07cf57795fef3ed336638489f15bbcd101))
* **recorder:** type a recorded `$` as text, not a key token or variable ([d65c7fa](https://github.com/doc-detective/doc-detective/commit/d65c7fa558f9d0c3f5176d8b7cba78f0f377191d))
* **recorder:** wait longer before revoking a saved file's URL ([b596723](https://github.com/doc-detective/doc-detective/commit/b5967232277ed977df9ffb5914dd8c17d89a7087))
* **record:** exit after enter when stdin is a pipe that stays open ([0d82d85](https://github.com/doc-detective/doc-detective/commit/0d82d85095ee8baebdd67f86bc5df4103c848d26))
* **record:** keep watching a windows field when another window raises focus ([561e440](https://github.com/doc-detective/doc-detective/commit/561e4408aed0bebcfb0ce58dbe94d9b978dd3a8a))
* **record:** leave out keys a windows app's type step can't press ([e1f2a4d](https://github.com/doc-detective/doc-detective/commit/e1f2a4d0f31210e85742ebabbf07ac9d1e60158f))
* **record:** let a backlogged windows helper drain before stop kills it ([67bb9c6](https://github.com/doc-detective/doc-detective/commit/67bb9c66001fc7e835cb0c6146cec5347a36f76d))
* **record:** read a windows field's baseline as its focus event arrives ([166d3a4](https://github.com/doc-detective/doc-detective/commit/166d3a49834f7a11c9a8407bcfea60911c49984c))
* **record:** show the windows helper's own error when it can't start ([eb226c8](https://github.com/doc-detective/doc-detective/commit/eb226c8ef9dbb32cc2a1ecf35a62ab11eee0c623))
* **record:** wait for getevent to open the android touchscreen ([e1336df](https://github.com/doc-detective/doc-detective/commit/e1336dfce9905f7831255e17f799d86a3d4af51b))
* **runner:** read getRunner's Appium output so the session keeps answering ([3d3e104](https://github.com/doc-detective/doc-detective/commit/3d3e104c1ed6d2ca1686141882705b15c4e24a48))
* **runtime:** retry the toolchain install's final move while Windows holds the files ([#1189](https://github.com/doc-detective/doc-detective/issues/1189)) ([999f29e](https://github.com/doc-detective/doc-detective/commit/999f29e50ab3166d402686175854439f9dee4456))
* **runtime:** send installer progress to stderr so JIT installs keep stdout clean ([#1190](https://github.com/doc-detective/doc-detective/issues/1190)) ([947c1d1](https://github.com/doc-detective/doc-detective/commit/947c1d11c66a4d31464a22e5728f04f85379f9c9))
* **shard:** break a remote spec's tie on its download name ([62fbfc9](https://github.com/doc-detective/doc-detective/commit/62fbfc9db45bfcdde5972ddf80c734590d8b3a5b))
* **shard:** cut a URL's query without a backtracking regex ([3b61073](https://github.com/doc-detective/doc-detective/commit/3b61073451fde2a2fafd8adefdb0eff69e1ea7db))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([f2fc9c8](https://github.com/doc-detective/doc-detective/commit/f2fc9c8bc8aa6889a12dacb29bb4621bbfff5282))
* **shard:** keep `shard` in results when filters leave no specs ([300e83f](https://github.com/doc-detective/doc-detective/commit/300e83f39c8f1d11894050d836b7e69f0a33841c))
* **shard:** keep a setup-only dry-run plan's specs ([e11d1c5](https://github.com/doc-detective/doc-detective/commit/e11d1c52ec5c0cb498460d8ccc528cbee49474db))
* **shard:** keep the download map through a pre-resolved merge ([ba1ae30](https://github.com/doc-detective/doc-detective/commit/ba1ae30b10a3b333356bf701fea3bb067b4e8633))
* **shard:** keep URL credentials and query out of remote spec IDs ([e7f7632](https://github.com/doc-detective/doc-detective/commit/e7f763234ec87a164a7db976be06832c118afb4a))
* **shard:** key specs by their own file and fold content into `runKey` ([baa133d](https://github.com/doc-detective/doc-detective/commit/baa133d94bbfbeb99d167b38209cd0ef81fef7fd))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([1c8582b](https://github.com/doc-detective/doc-detective/commit/1c8582b2e039e69cf401627c1bdd1689c375cf1a))
* **shard:** refuse a --shard index with leading zeros at the flag ([85844a9](https://github.com/doc-detective/doc-detective/commit/85844a959fadac1babc43a16cbbc077563055bdd))
* **shard:** regenerate references and address review ([8546223](https://github.com/doc-detective/doc-detective/commit/85462234bba533b24c34a2e325dd387edceabcfb))
* **shard:** reject shard numbers past the safe-integer range ([f3b9a1b](https://github.com/doc-detective/doc-detective/commit/f3b9a1be2288b5c3dc9b981c21b06df15eed93c7))
* **shard:** shard before the runtime preflight ([ff52faf](https://github.com/doc-detective/doc-detective/commit/ff52fafdbc9777f18fac1511520216e619447491))
* **shard:** skip browser detection for an empty API shard ([8318fc1](https://github.com/doc-detective/doc-detective/commit/8318fc12e03c6c97761fffd2828aac32013a502a))
* **shard:** skip the running line when the run has no main specs ([e87d698](https://github.com/doc-detective/doc-detective/commit/e87d69801b507de2f0f0e4d86baa3aa07c362444))
* **shard:** tell remote specs apart by query, and digest the parsed text ([4119746](https://github.com/doc-detective/doc-detective/commit/4119746297c42ddc3067278d5fd8eee58edcaa04))
* **surfaces:** read iOS ids from `name`, count exact matches first, and report page-source errors ([3f84308](https://github.com/doc-detective/doc-detective/commit/3f843081963ccd492ded96193c76cc242e59bdc8))
* **type:** press $DELETE$ and $BACKSPACE$ on windows app surfaces ([6d06523](https://github.com/doc-detective/doc-detective/commit/6d06523f56d44ab4fcd45e62a81651cb7c4fc0a0))

### Performance Improvements

* **record:** send only new events on each recorder poll ([424a344](https://github.com/doc-detective/doc-detective/commit/424a344d88b80aa7d4f293cc777bcb80b1e3a465))

## [5.15.0-recorder.1](https://github.com/doc-detective/doc-detective/compare/v5.14.0...v5.15.0-recorder.1) (2026-12-12)

### Features

* **cli:** add --shard <index/total> ([6b83658](https://github.com/doc-detective/doc-detective/commit/6b8365896420c6c7b31c70164e1419ea98c78de7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([e2a1fd5](https://github.com/doc-detective/doc-detective/commit/e2a1fd565349150e67684b9f828a0f44bb56ef8d))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([12a6a5d](https://github.com/doc-detective/doc-detective/commit/12a6a5d14cf33902a9d03d0c85b38043b8b3bd30))
* **common:** add `shard` to config_v3 and report_v3 ([590ec29](https://github.com/doc-detective/doc-detective/commit/590ec293d791f7b1a0f40648956429d7bb73173c))
* **common:** add `shards` and per-spec `shardIndex` to results ([5e39899](https://github.com/doc-detective/doc-detective/commit/5e398992ec77f0589f14b5f33b1219346f12b5f7))
* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **core:** add mergeShardResults to combine a shard set's results ([0868ace](https://github.com/doc-detective/doc-detective/commit/0868ace631878f8fb8378034b19bafffdca1aa2f))
* **core:** add shard partition helpers ([b06e752](https://github.com/doc-detective/doc-detective/commit/b06e752be9b8679a264e1c5a08f03e962cc46536))
* **core:** run only this shard's slice with `shard` ([5bd5e3f](https://github.com/doc-detective/doc-detective/commit/5bd5e3f5d84254d83f00f3858f4c381b1c98f221))
* **editor:** theme the test editor with --dd-editor-* properties and dark defaults ([d4f200f](https://github.com/doc-detective/doc-detective/commit/d4f200fbbddab1ddd799344dc527aecc2809824a))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **inspect:** count query and suggest matches with the runner's find ([fb4ee50](https://github.com/doc-detective/doc-detective/commit/fb4ee506125c6351d1ec1a71cf08c55a332e147b))
* **inspect:** keep record's password variable, not the password, in kept type steps ([5ef926a](https://github.com/doc-detective/doc-detective/commit/5ef926a95e8d6f42a527226b62f9dec04d9f7f2e))
* **inspect:** return the page's url and title from do ([50fe7eb](https://github.com/doc-detective/doc-detective/commit/50fe7eb39f942fc40611e9eb3979dd174b388494))
* **inspect:** start android apps on emulators through the runner's preflight ([cbbf513](https://github.com/doc-detective/doc-detective/commit/cbbf51354fa02db88468b93c3eaa6344980bfc1f))
* **merge:** refuse shards that ran with different configs ([afde17c](https://github.com/doc-detective/doc-detective/commit/afde17c095c5b9aa77974a00560bfa1836fdc65e))
* **record:** add the windows accessibility recorder helper ([24cd6b7](https://github.com/doc-detective/doc-detective/commit/24cd6b71fe26daeea85f8ea8a59d4e438d9f1a1d))
* **record:** capture taps and typing on android emulators ([14204f4](https://github.com/doc-detective/doc-detective/commit/14204f4e40f56846153862ea71095eb3b22627e2))
* **recorder:** add the doc-detective inspect command ([d063d9a](https://github.com/doc-detective/doc-detective/commit/d063d9a947399421eda44a8b6efd2ecce2915c67))
* **recorder:** add the inspector engine over the runner's runStep ([ff25ee7](https://github.com/doc-detective/doc-detective/commit/ff25ee78c6f58de4b3b88190f8baff02a774296b))
* **recorder:** add the inspector's json-lines stdio transport ([2e20bd3](https://github.com/doc-detective/doc-detective/commit/2e20bd37a07c67b612522e54d0572a0949c27564))
* **recorder:** add the inspector's session core for every inspect op ([ee0e80b](https://github.com/doc-detective/doc-detective/commit/ee0e80b9288f7e6bc33f581f425ed44eed4d8f9e))
* **recorder:** choose recorded locators with the runner's find ([f0872a3](https://github.com/doc-detective/doc-detective/commit/f0872a3f4fb566c2f7a23de515510fc284b0ebe8))
* **recorder:** count a pick's matches with the runner's find ([6ccd9c9](https://github.com/doc-detective/doc-detective/commit/6ccd9c97d5da199243e923217e969453786f6a4e))
* **recorder:** describe browser pages as the inspector's element tree ([6b9bf4a](https://github.com/doc-detective/doc-detective/commit/6b9bf4a6301cadd6265269ca5dc22b959c084a2b))
* **recorder:** forward /api/inspect to an inspect session ([e77b544](https://github.com/doc-detective/doc-detective/commit/e77b544d229754835eea477e07415ec5368e5333))
* **recorder:** give each later password field its own variable ([04eedf7](https://github.com/doc-detective/doc-detective/commit/04eedf7d5b5387c1ceede6e6525a50f868088bf3))
* **recorder:** inspect surfaces from the recorder window ([2fbc5cc](https://github.com/doc-detective/doc-detective/commit/2fbc5cc4f904af7ba2a7e9fa5b40cdc959acaf60))
* **recorder:** map app page source onto the inspector's element tree ([056af39](https://github.com/doc-detective/doc-detective/commit/056af39461a3c44b414c690008dbcc4a81dfc413))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** rate app locators and disable browser-only actions on apps ([73c6a24](https://github.com/doc-detective/doc-detective/commit/73c6a24e024847b503bd99928dfea07940fc696b))
* **recorder:** record Android swipes and typing that lands before the first refresh ([759e830](https://github.com/doc-detective/doc-detective/commit/759e830f821239b05cad1061e5db37451f6d481d))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** report inspect mode, surfaces, and screenshots to the window ([fb0b2ea](https://github.com/doc-detective/doc-detective/commit/fb0b2eaa8ca48667232dc2160f976fc8b2ccc0a9))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))
* **recorder:** turn native app events into recorder steps ([7f6dde3](https://github.com/doc-detective/doc-detective/commit/7f6dde37d69c9a442c27804f8592d0889ecd87ee))
* **record:** record windows apps and android emulator apps with --app ([23eca3f](https://github.com/doc-detective/doc-detective/commit/23eca3f42c447e8b373963c5f8cdf8f1161c37dd))
* **shard:** report `specKeys` and `runKey` in a shard's results ([ef3a1e4](https://github.com/doc-detective/doc-detective/commit/ef3a1e494f56ac08b9561b3b39b63fb709007e4e))

### Bug Fixes

* **app-surface:** find WebView elements and recorded XPaths in Android apps ([6e997f6](https://github.com/doc-detective/doc-detective/commit/6e997f675f793dd101ef2722c0a8ca000c39e2a9))
* **app-surface:** swipe Android pages from the center and wait out a find's timeout ([4f31315](https://github.com/doc-detective/doc-detective/commit/4f313159fc299e0a7ca39fcbaefebc57f56078e1))
* **app:** match app element text like web text (ADR 01275) ([46c4249](https://github.com/doc-detective/doc-detective/commit/46c4249f0372da8e2ac4ba4725c98ef9f8ff9247))
* **apps:** find an android element by resource-id through the id strategy ([de0dc28](https://github.com/doc-detective/doc-detective/commit/de0dc28617d3e8f05e3f9cd9dc5b84a616cfeb94))
* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([442bf92](https://github.com/doc-detective/doc-detective/commit/442bf9250d4df1267bb118bbb7fcb7ec9278b87c))
* **extension:** answer a failed storage write with an error ([1b1a986](https://github.com/doc-detective/doc-detective/commit/1b1a986ca7f4d93eba70e44bb90e3915871fbeaa))
* **extension:** ask before clearing without confirm(), and drain writes before Stop and Pick ([e87bb63](https://github.com/doc-detective/doc-detective/commit/e87bb63fb32aa30049dc07d8620bafc41aa5452b))
* **extension:** clear the draft only after the page confirms start ([cf465b8](https://github.com/doc-detective/doc-detective/commit/cf465b8e9ad3d07644f09a8865483c8b4a20006c))
* **extension:** keep the draft on a failed start, and report unsaved edits ([7598456](https://github.com/doc-detective/doc-detective/commit/759845628b99d8d9d5f9a616ed64b6725df96548))
* **extension:** keep the popup's edited test across reopening ([8741562](https://github.com/doc-detective/doc-detective/commit/87415624406032894448ebf0ecba6de08b59edd5))
* **extension:** report a rejected start, stop, or copy in the popup ([58e3550](https://github.com/doc-detective/doc-detective/commit/58e3550016904db4a4bc3cd30133909a3181e39b))
* **extension:** report start and storage failures, and lock edits while recording ([aafe60b](https://github.com/doc-detective/doc-detective/commit/aafe60b739a8439ec3c9c7128308c3b45aec836d))
* **extension:** start in one write, and keep the unsaved-edit warning beside errors ([78d8209](https://github.com/doc-detective/doc-detective/commit/78d8209ea3b629dee8215fccb12e8ab172611c24))
* **find:** look up a regex elementAria from Chrome's accessibility tree ([fda064e](https://github.com/doc-detective/doc-detective/commit/fda064e02aca70232019d8e7ce3da2a83cf66d31))
* **find:** look up exact elementAria and elementClass without scanning every element ([a65bc73](https://github.com/doc-detective/doc-detective/commit/a65bc73f4aece40e476bc341d9c818f6f9ff60d9))
* **find:** quote an id or test id that holds a double quote ([aed3f2c](https://github.com/doc-detective/doc-detective/commit/aed3f2c85713bd9a3f88d7c72fc51d4e0cc848fa))
* **inspect:** check every query pattern, and keep the stopped notice ([35d8a4d](https://github.com/doc-detective/doc-detective/commit/35d8a4d10d8be6e6d09d3afc98968c4f989a8d46))
* **inspect:** guard app teardown and tree platform, use async fs, stop enter wait ([657c727](https://github.com/doc-detective/doc-detective/commit/657c7270a6a8c9c8ea511f0c4d4578c92788bfed))
* **inspect:** ignore a byte order mark before the first --stdio request ([27cc1b3](https://github.com/doc-detective/doc-detective/commit/27cc1b3e45fd5b85dd88e87960c38d1891bbf6fb))
* **inspect:** keep --json and --quiet written before `inspect` ([c3e2d4a](https://github.com/doc-detective/doc-detective/commit/c3e2d4a60ac5bf4a5d7efec859733d7d2903d035))
* **inspect:** keep stdout protocol-only under --stdio ([400ef52](https://github.com/doc-detective/doc-detective/commit/400ef5290bdc5ef1e56e482965860db41f154b1a))
* **inspect:** match app selectors in one walk and refuse a bad text pattern ([0d22a88](https://github.com/doc-detective/doc-detective/commit/0d22a886377b0f0a5ebb79e2fefcd2c73a4b4db3))
* **inspect:** never overwrite an --output that appears mid-session ([c6ae545](https://github.com/doc-detective/doc-detective/commit/c6ae5453fc434deae53977baa35c44a5e1403a5c))
* **inspect:** refuse a query with no locator field ([f65ace5](https://github.com/doc-detective/doc-detective/commit/f65ace59273577e29ad24d4cd6fff1a9cbc60cfb))
* **inspect:** write the --stdio BOM as an escape, and check do's title shape ([b6eb8b1](https://github.com/doc-detective/doc-detective/commit/b6eb8b17c86038f2d065eef1c557449800cca2dd))
* **merge:** check each spec's content digest, and widen the comparison warning ([c01e16f](https://github.com/doc-detective/doc-detective/commit/c01e16f2ac191a52a25afe777a1c8f463cf9af1a))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([1b1690b](https://github.com/doc-detective/doc-detective/commit/1b1690b04b294e261b85107ce8daf40cc47c4f71))
* **merge:** check shards by run identity and keep captures reachable ([0955b68](https://github.com/doc-detective/doc-detective/commit/0955b68d296f6c8deb3114985c8fc524753d8734))
* **merge:** don't name config in the different-runs message ([3e74dde](https://github.com/doc-detective/doc-detective/commit/3e74ddef6d8523239defb9abb160d2d8589fe800))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([226c829](https://github.com/doc-detective/doc-detective/commit/226c829b0969c4217cbacda88341bdc57c222f4a))
* **merge:** name read errors in words, and keep the comparison warning at error ([d163f02](https://github.com/doc-detective/doc-detective/commit/d163f02ccb2bb524a803dc180d26ea7244845d30))
* **merge:** name the cause when a results path can't be listed ([373f17f](https://github.com/doc-detective/doc-detective/commit/373f17fa6dbcbc2c4a9a1556e9afc4754070e685))
* **merge:** never take the merged `fixed` count below 0 ([94b76c5](https://github.com/doc-detective/doc-detective/commit/94b76c578d16b4700611a4fdcffad147a6ab74a2))
* **merge:** reserve the run folder exclusively, and tighten two checks ([ef846b7](https://github.com/doc-detective/doc-detective/commit/ef846b7256dbd4d8ba77b1de9f146d551fb5057f))
* **record:** clear a windows field that held text before typing ([aca334c](https://github.com/doc-detective/doc-detective/commit/aca334c9117cfd082ddf6ef60a8f01c4f0e2c843))
* **recorder:** ask before start recording clears the side panel's steps ([e783dd0](https://github.com/doc-detective/doc-detective/commit/e783dd045de7667df5a631ce1ddc8eb6a0a0f270))
* **recorder:** check locators of channel events, and honor a disabled fieldset ([4c21a55](https://github.com/doc-detective/doc-detective/commit/4c21a556e3ca3b910f1b8346c21725887f102c23))
* **recorder:** check locators of events that arrive during the last collection ([297a06c](https://github.com/doc-detective/doc-detective/commit/297a06caf20cf2da6fa517f0ced222266d43e009))
* **recorder:** clean up on sigterm and report an unreachable extension worker ([0995e67](https://github.com/doc-detective/doc-detective/commit/0995e6745a2ab122d91dbc808cf03a5e245417f9))
* **recorder:** close the recorder window when its setup fails ([93c81bc](https://github.com/doc-detective/doc-detective/commit/93c81bc5b72885cfe250dfbd8f890d14201fb259))
* **recorder:** compare token bytes, cap the request body, and catch handler errors ([7a2f0df](https://github.com/doc-detective/doc-detective/commit/7a2f0dfe226d30d19836f1b6213febd8b4533e89))
* **recorder:** copy the session's surface tags into the inspect editor's steps ([886df45](https://github.com/doc-detective/doc-detective/commit/886df452ac53e04f49911ebc7238bc395d268413))
* **recorder:** don't promote a locator that matched two elements when the event happened ([58ed558](https://github.com/doc-detective/doc-detective/commit/58ed558b5edd6a59f8cbae01f82017df487621e3))
* **recorder:** don't record a Windows field's background changes as typing ([a00f106](https://github.com/doc-detective/doc-detective/commit/a00f106070d77b25cfa3cff391aa69b729b28ad9))
* **recorder:** drop a navigation only after a click or enter that navigates by itself ([278aa5a](https://github.com/doc-detective/doc-detective/commit/278aa5a2a9fb0abede524722dcf122ee0b6e1d93))
* **recorder:** drop a navigation only right after the click or enter that caused it ([b59d483](https://github.com/doc-detective/doc-detective/commit/b59d48328da2b5ab92476d003588c7eb7531c59a))
* **recorder:** drop a tap whose handling fails instead of crashing the android capture ([37ea0d7](https://github.com/doc-detective/doc-detective/commit/37ea0d70058d53f62ecd7a144a6accf5d78219f6))
* **recorder:** escape every regex metacharacter in the touchscreen grep ([14beb7d](https://github.com/doc-detective/doc-detective/commit/14beb7dc2b7222eb7e935b95298e5032b544c362))
* **recorder:** find a form's default button among image inputs too ([50c38f8](https://github.com/doc-detective/doc-detective/commit/50c38f8b0f48936ef21f65a7d3dd479dd2d6e83a))
* **recorder:** give inspect screenshots a long-form temp path ([52ee9e1](https://github.com/doc-detective/doc-detective/commit/52ee9e14678daf2f17430fc61dca1e0188fc94fd))
* **recorder:** honor global flags, json output, and the no-overwrite promise ([6f33aca](https://github.com/doc-detective/doc-detective/commit/6f33acacec6b9b4dd3606dde2994d9582946ff57))
* **recorder:** keep a pick click from canceling a pending navigating click ([9920e72](https://github.com/doc-detective/doc-detective/commit/9920e722a9a5def4da78e51ed4fc1c6c14564f5b))
* **recorder:** keep events that arrive while the last locators are checked ([de45776](https://github.com/doc-detective/doc-detective/commit/de457769b2a9171b98ad6d876c8530f06381169e))
* **recorder:** keep every test's kept steps after the checklist ([dc5f91b](https://github.com/doc-detective/doc-detective/commit/dc5f91b3e7136053da1437a0c9c5bef3debb5dbf))
* **recorder:** keep recorded steps collapsed and widen the steps column ([fe9f178](https://github.com/doc-detective/doc-detective/commit/fe9f178e4b4fcd66f3dc40c2dff53ead6c16e3bd))
* **recorder:** keep sent events through a failed drain, and warn when steps may be lost ([990dfac](https://github.com/doc-detective/doc-detective/commit/990dfac7abebc5301d1c2cb71ce4bb41be96e454))
* **recorder:** keep the extension's event queue going after a failed storage write ([64575bb](https://github.com/doc-detective/doc-detective/commit/64575bb805d8a1b93ff686a57fc32f3bcf105e27))
* **recorder:** keep the space after the touchscreen path in the getevent grep ([a28f386](https://github.com/doc-detective/doc-detective/commit/a28f386a68f453c9784fcaf3aacf562dbc5f8fe9))
* **recorder:** keep the token out of the URL and refuse cross-origin API calls ([e12bdb1](https://github.com/doc-detective/doc-detective/commit/e12bdb1a4c20d330078b1165150cf921c826c460))
* **recorder:** locate by text only for interactive roles ([30627c0](https://github.com/doc-detective/doc-detective/commit/30627c0646d7b298ae39ca3bb38a6b4e7d295957))
* **recorder:** map real NovaWindows page source in the inspector tree ([f8b0d53](https://github.com/doc-detective/doc-detective/commit/f8b0d5313b42f4a4610e02e9aafb53e917f57e92))
* **recorder:** mask environment values in the record result line ([960ae85](https://github.com/doc-detective/doc-detective/commit/960ae85d73bdb7a8a42b64a58c2a9773ee1ae682))
* **recorder:** name the cause when an app's target or helper can't start ([5b03082](https://github.com/doc-detective/doc-detective/commit/5b030828576d72a696305d66c30e1098845397a3))
* **recorder:** never close an app the inspector didn't launch ([df4de13](https://github.com/doc-detective/doc-detective/commit/df4de13856a947b22cc6c944edcd39484eee2de6))
* **recorder:** parse a windows page source as a windows tree ([12d5e0c](https://github.com/doc-detective/doc-detective/commit/12d5e0cb4bf3bef1f32a5aa9402cf23561959aa5))
* **recorder:** re-check page locators in app recordings and keep a later Start ([84e59da](https://github.com/doc-detective/doc-detective/commit/84e59da137aa391563014c18600a68498491f7c6))
* **recorder:** read a negative `since` from the start of the events ([a342173](https://github.com/doc-detective/doc-detective/commit/a342173e6bef4122b43e03c0f8e890c9471c42af))
* **recorder:** read a windows field's value before keys and on blur ([8fda830](https://github.com/doc-detective/doc-detective/commit/8fda830d051c2083e4d32617711b284691748099))
* **recorder:** read the main display's touchscreen on api 34 emulators ([aa5747d](https://github.com/doc-detective/doc-detective/commit/aa5747d330a22a9eb19a74b56df06256fca98dbe))
* **recorder:** record a field a tap opened without delete keys ([9ed26ea](https://github.com/doc-detective/doc-detective/commit/9ed26ea7b09a89f1412d82bdaf5b440f77d4107a))
* **recorder:** record only the page's window, not the Recorder window ([d8fa2be](https://github.com/doc-detective/doc-detective/commit/d8fa2bed9803dd4e4c9e58499a05a059eedbeec2))
* **recorder:** refuse a touchscreen path that isn't a plain input device ([cf9eaba](https://github.com/doc-detective/doc-detective/commit/cf9eabadddc3a7bba0a9889d2d3ccd6fa07a6e88))
* **recorder:** replay field edits, keyboard focus, and address-bar visits faithfully ([620c4f0](https://github.com/doc-detective/doc-detective/commit/620c4f024307c37322e420cd5287413a5d61425a))
* **recorder:** retry a failed window check instead of ending the recording ([079f824](https://github.com/doc-detective/doc-detective/commit/079f8246fcfe7d1a15f3395de9e5f50d327b697c))
* **recorder:** save events still arriving after the last checks, and say they're unchecked ([29ac309](https://github.com/doc-detective/doc-detective/commit/29ac309219f64ab1092f831f37bff5eba9d8ecf4))
* **recorder:** send events over bidi, follow implicit submission, and retry the last drain ([f155950](https://github.com/doc-detective/doc-detective/commit/f1559500646fe06582bb133bf1e1e9cd0cc0fd3f))
* **recorder:** set a click or enter's navigates flag after the page's handlers run ([29937aa](https://github.com/doc-detective/doc-detective/commit/29937aa6c564524745826d4f0e6b188de22647fa))
* **recorder:** show the in-progress step and refresh the Inspect tab while recording ([83caf49](https://github.com/doc-detective/doc-detective/commit/83caf49a31dea145e92b83782c0b8aea2981ddcc))
* **recorder:** show the recording stopped in the recorder window ([de31ce1](https://github.com/doc-detective/doc-detective/commit/de31ce138db6eaae0f91c489e026a1ed966b5ee9))
* **recorder:** skip a channel message that isn't JSON ([27d9979](https://github.com/doc-detective/doc-detective/commit/27d99798146de83f4d74520d701dc2bb12d020fb))
* **recorder:** start the inspect window's editor from the kept steps ([99de387](https://github.com/doc-detective/doc-detective/commit/99de387ba412174f4da1deb35becd91b895a3688))
* **recorder:** stop polling and disable save once the spec is saved ([2b9be73](https://github.com/doc-detective/doc-detective/commit/2b9be73db8358a1a1f2a636c17fda215bfd56b80))
* **recorder:** type a recorded `$` as text, not a key token or variable ([d65c7fa](https://github.com/doc-detective/doc-detective/commit/d65c7fa558f9d0c3f5176d8b7cba78f0f377191d))
* **recorder:** wait longer before revoking a saved file's URL ([b596723](https://github.com/doc-detective/doc-detective/commit/b5967232277ed977df9ffb5914dd8c17d89a7087))
* **record:** exit after enter when stdin is a pipe that stays open ([0d82d85](https://github.com/doc-detective/doc-detective/commit/0d82d85095ee8baebdd67f86bc5df4103c848d26))
* **record:** keep watching a windows field when another window raises focus ([561e440](https://github.com/doc-detective/doc-detective/commit/561e4408aed0bebcfb0ce58dbe94d9b978dd3a8a))
* **record:** leave out keys a windows app's type step can't press ([e1f2a4d](https://github.com/doc-detective/doc-detective/commit/e1f2a4d0f31210e85742ebabbf07ac9d1e60158f))
* **record:** let a backlogged windows helper drain before stop kills it ([67bb9c6](https://github.com/doc-detective/doc-detective/commit/67bb9c66001fc7e835cb0c6146cec5347a36f76d))
* **record:** read a windows field's baseline as its focus event arrives ([166d3a4](https://github.com/doc-detective/doc-detective/commit/166d3a49834f7a11c9a8407bcfea60911c49984c))
* **record:** show the windows helper's own error when it can't start ([eb226c8](https://github.com/doc-detective/doc-detective/commit/eb226c8ef9dbb32cc2a1ecf35a62ab11eee0c623))
* **record:** wait for getevent to open the android touchscreen ([e1336df](https://github.com/doc-detective/doc-detective/commit/e1336dfce9905f7831255e17f799d86a3d4af51b))
* **runner:** read getRunner's Appium output so the session keeps answering ([3d3e104](https://github.com/doc-detective/doc-detective/commit/3d3e104c1ed6d2ca1686141882705b15c4e24a48))
* **runtime:** retry the toolchain install's final move while Windows holds the files ([#1189](https://github.com/doc-detective/doc-detective/issues/1189)) ([999f29e](https://github.com/doc-detective/doc-detective/commit/999f29e50ab3166d402686175854439f9dee4456))
* **runtime:** send installer progress to stderr so JIT installs keep stdout clean ([#1190](https://github.com/doc-detective/doc-detective/issues/1190)) ([947c1d1](https://github.com/doc-detective/doc-detective/commit/947c1d11c66a4d31464a22e5728f04f85379f9c9))
* **shard:** break a remote spec's tie on its download name ([62fbfc9](https://github.com/doc-detective/doc-detective/commit/62fbfc9db45bfcdde5972ddf80c734590d8b3a5b))
* **shard:** cut a URL's query without a backtracking regex ([3b61073](https://github.com/doc-detective/doc-detective/commit/3b61073451fde2a2fafd8adefdb0eff69e1ea7db))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([f2fc9c8](https://github.com/doc-detective/doc-detective/commit/f2fc9c8bc8aa6889a12dacb29bb4621bbfff5282))
* **shard:** keep `shard` in results when filters leave no specs ([300e83f](https://github.com/doc-detective/doc-detective/commit/300e83f39c8f1d11894050d836b7e69f0a33841c))
* **shard:** keep a setup-only dry-run plan's specs ([e11d1c5](https://github.com/doc-detective/doc-detective/commit/e11d1c52ec5c0cb498460d8ccc528cbee49474db))
* **shard:** keep the download map through a pre-resolved merge ([ba1ae30](https://github.com/doc-detective/doc-detective/commit/ba1ae30b10a3b333356bf701fea3bb067b4e8633))
* **shard:** keep URL credentials and query out of remote spec IDs ([e7f7632](https://github.com/doc-detective/doc-detective/commit/e7f763234ec87a164a7db976be06832c118afb4a))
* **shard:** key specs by their own file and fold content into `runKey` ([baa133d](https://github.com/doc-detective/doc-detective/commit/baa133d94bbfbeb99d167b38209cd0ef81fef7fd))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([1c8582b](https://github.com/doc-detective/doc-detective/commit/1c8582b2e039e69cf401627c1bdd1689c375cf1a))
* **shard:** refuse a --shard index with leading zeros at the flag ([85844a9](https://github.com/doc-detective/doc-detective/commit/85844a959fadac1babc43a16cbbc077563055bdd))
* **shard:** regenerate references and address review ([8546223](https://github.com/doc-detective/doc-detective/commit/85462234bba533b24c34a2e325dd387edceabcfb))
* **shard:** reject shard numbers past the safe-integer range ([f3b9a1b](https://github.com/doc-detective/doc-detective/commit/f3b9a1be2288b5c3dc9b981c21b06df15eed93c7))
* **shard:** shard before the runtime preflight ([ff52faf](https://github.com/doc-detective/doc-detective/commit/ff52fafdbc9777f18fac1511520216e619447491))
* **shard:** skip browser detection for an empty API shard ([8318fc1](https://github.com/doc-detective/doc-detective/commit/8318fc12e03c6c97761fffd2828aac32013a502a))
* **shard:** skip the running line when the run has no main specs ([e87d698](https://github.com/doc-detective/doc-detective/commit/e87d69801b507de2f0f0e4d86baa3aa07c362444))
* **shard:** tell remote specs apart by query, and digest the parsed text ([4119746](https://github.com/doc-detective/doc-detective/commit/4119746297c42ddc3067278d5fd8eee58edcaa04))
* **surfaces:** read iOS ids from `name`, count exact matches first, and report page-source errors ([3f84308](https://github.com/doc-detective/doc-detective/commit/3f843081963ccd492ded96193c76cc242e59bdc8))
* **type:** press $DELETE$ and $BACKSPACE$ on windows app surfaces ([6d06523](https://github.com/doc-detective/doc-detective/commit/6d06523f56d44ab4fcd45e62a81651cb7c4fc0a0))

### Performance Improvements

* **record:** send only new events on each recorder poll ([424a344](https://github.com/doc-detective/doc-detective/commit/424a344d88b80aa7d4f293cc777bcb80b1e3a465))

## [5.15.0-inspect-agent-help.1](https://github.com/doc-detective/doc-detective/compare/v5.14.0...v5.15.0-inspect-agent-help.1) (2026-12-12)

### Features

* **cli:** add --shard <index/total> ([6b83658](https://github.com/doc-detective/doc-detective/commit/6b8365896420c6c7b31c70164e1419ea98c78de7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([e2a1fd5](https://github.com/doc-detective/doc-detective/commit/e2a1fd565349150e67684b9f828a0f44bb56ef8d))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([12a6a5d](https://github.com/doc-detective/doc-detective/commit/12a6a5d14cf33902a9d03d0c85b38043b8b3bd30))
* **common:** add `shard` to config_v3 and report_v3 ([590ec29](https://github.com/doc-detective/doc-detective/commit/590ec293d791f7b1a0f40648956429d7bb73173c))
* **common:** add `shards` and per-spec `shardIndex` to results ([5e39899](https://github.com/doc-detective/doc-detective/commit/5e398992ec77f0589f14b5f33b1219346f12b5f7))
* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **core:** add mergeShardResults to combine a shard set's results ([0868ace](https://github.com/doc-detective/doc-detective/commit/0868ace631878f8fb8378034b19bafffdca1aa2f))
* **core:** add shard partition helpers ([b06e752](https://github.com/doc-detective/doc-detective/commit/b06e752be9b8679a264e1c5a08f03e962cc46536))
* **core:** run only this shard's slice with `shard` ([5bd5e3f](https://github.com/doc-detective/doc-detective/commit/5bd5e3f5d84254d83f00f3858f4c381b1c98f221))
* **editor:** theme the test editor with --dd-editor-* properties and dark defaults ([d4f200f](https://github.com/doc-detective/doc-detective/commit/d4f200fbbddab1ddd799344dc527aecc2809824a))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **inspect:** count query and suggest matches with the runner's find ([fb4ee50](https://github.com/doc-detective/doc-detective/commit/fb4ee506125c6351d1ec1a71cf08c55a332e147b))
* **inspect:** keep record's password variable, not the password, in kept type steps ([5ef926a](https://github.com/doc-detective/doc-detective/commit/5ef926a95e8d6f42a527226b62f9dec04d9f7f2e))
* **inspect:** return the page's url and title from do ([50fe7eb](https://github.com/doc-detective/doc-detective/commit/50fe7eb39f942fc40611e9eb3979dd174b388494))
* **inspect:** start android apps on emulators through the runner's preflight ([cbbf513](https://github.com/doc-detective/doc-detective/commit/cbbf51354fa02db88468b93c3eaa6344980bfc1f))
* **merge:** refuse shards that ran with different configs ([afde17c](https://github.com/doc-detective/doc-detective/commit/afde17c095c5b9aa77974a00560bfa1836fdc65e))
* **record:** add the windows accessibility recorder helper ([24cd6b7](https://github.com/doc-detective/doc-detective/commit/24cd6b71fe26daeea85f8ea8a59d4e438d9f1a1d))
* **record:** capture taps and typing on android emulators ([14204f4](https://github.com/doc-detective/doc-detective/commit/14204f4e40f56846153862ea71095eb3b22627e2))
* **recorder:** add the doc-detective inspect command ([d063d9a](https://github.com/doc-detective/doc-detective/commit/d063d9a947399421eda44a8b6efd2ecce2915c67))
* **recorder:** add the inspector engine over the runner's runStep ([ff25ee7](https://github.com/doc-detective/doc-detective/commit/ff25ee78c6f58de4b3b88190f8baff02a774296b))
* **recorder:** add the inspector's json-lines stdio transport ([2e20bd3](https://github.com/doc-detective/doc-detective/commit/2e20bd37a07c67b612522e54d0572a0949c27564))
* **recorder:** add the inspector's session core for every inspect op ([ee0e80b](https://github.com/doc-detective/doc-detective/commit/ee0e80b9288f7e6bc33f581f425ed44eed4d8f9e))
* **recorder:** choose recorded locators with the runner's find ([f0872a3](https://github.com/doc-detective/doc-detective/commit/f0872a3f4fb566c2f7a23de515510fc284b0ebe8))
* **recorder:** count a pick's matches with the runner's find ([6ccd9c9](https://github.com/doc-detective/doc-detective/commit/6ccd9c97d5da199243e923217e969453786f6a4e))
* **recorder:** describe browser pages as the inspector's element tree ([6b9bf4a](https://github.com/doc-detective/doc-detective/commit/6b9bf4a6301cadd6265269ca5dc22b959c084a2b))
* **recorder:** forward /api/inspect to an inspect session ([e77b544](https://github.com/doc-detective/doc-detective/commit/e77b544d229754835eea477e07415ec5368e5333))
* **recorder:** give each later password field its own variable ([04eedf7](https://github.com/doc-detective/doc-detective/commit/04eedf7d5b5387c1ceede6e6525a50f868088bf3))
* **recorder:** inspect surfaces from the recorder window ([2fbc5cc](https://github.com/doc-detective/doc-detective/commit/2fbc5cc4f904af7ba2a7e9fa5b40cdc959acaf60))
* **recorder:** map app page source onto the inspector's element tree ([056af39](https://github.com/doc-detective/doc-detective/commit/056af39461a3c44b414c690008dbcc4a81dfc413))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** rate app locators and disable browser-only actions on apps ([73c6a24](https://github.com/doc-detective/doc-detective/commit/73c6a24e024847b503bd99928dfea07940fc696b))
* **recorder:** record Android swipes and typing that lands before the first refresh ([759e830](https://github.com/doc-detective/doc-detective/commit/759e830f821239b05cad1061e5db37451f6d481d))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** report inspect mode, surfaces, and screenshots to the window ([fb0b2ea](https://github.com/doc-detective/doc-detective/commit/fb0b2eaa8ca48667232dc2160f976fc8b2ccc0a9))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))
* **recorder:** turn native app events into recorder steps ([7f6dde3](https://github.com/doc-detective/doc-detective/commit/7f6dde37d69c9a442c27804f8592d0889ecd87ee))
* **record:** record windows apps and android emulator apps with --app ([23eca3f](https://github.com/doc-detective/doc-detective/commit/23eca3f42c447e8b373963c5f8cdf8f1161c37dd))
* **shard:** report `specKeys` and `runKey` in a shard's results ([ef3a1e4](https://github.com/doc-detective/doc-detective/commit/ef3a1e494f56ac08b9561b3b39b63fb709007e4e))

### Bug Fixes

* **app-surface:** find WebView elements and recorded XPaths in Android apps ([6e997f6](https://github.com/doc-detective/doc-detective/commit/6e997f675f793dd101ef2722c0a8ca000c39e2a9))
* **app-surface:** swipe Android pages from the center and wait out a find's timeout ([4f31315](https://github.com/doc-detective/doc-detective/commit/4f313159fc299e0a7ca39fcbaefebc57f56078e1))
* **app:** match app element text like web text (ADR 01275) ([46c4249](https://github.com/doc-detective/doc-detective/commit/46c4249f0372da8e2ac4ba4725c98ef9f8ff9247))
* **apps:** find an android element by resource-id through the id strategy ([de0dc28](https://github.com/doc-detective/doc-detective/commit/de0dc28617d3e8f05e3f9cd9dc5b84a616cfeb94))
* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([442bf92](https://github.com/doc-detective/doc-detective/commit/442bf9250d4df1267bb118bbb7fcb7ec9278b87c))
* **extension:** answer a failed storage write with an error ([1b1a986](https://github.com/doc-detective/doc-detective/commit/1b1a986ca7f4d93eba70e44bb90e3915871fbeaa))
* **extension:** ask before clearing without confirm(), and drain writes before Stop and Pick ([e87bb63](https://github.com/doc-detective/doc-detective/commit/e87bb63fb32aa30049dc07d8620bafc41aa5452b))
* **extension:** clear the draft only after the page confirms start ([cf465b8](https://github.com/doc-detective/doc-detective/commit/cf465b8e9ad3d07644f09a8865483c8b4a20006c))
* **extension:** keep the draft on a failed start, and report unsaved edits ([7598456](https://github.com/doc-detective/doc-detective/commit/759845628b99d8d9d5f9a616ed64b6725df96548))
* **extension:** keep the popup's edited test across reopening ([8741562](https://github.com/doc-detective/doc-detective/commit/87415624406032894448ebf0ecba6de08b59edd5))
* **extension:** report a rejected start, stop, or copy in the popup ([58e3550](https://github.com/doc-detective/doc-detective/commit/58e3550016904db4a4bc3cd30133909a3181e39b))
* **extension:** report start and storage failures, and lock edits while recording ([aafe60b](https://github.com/doc-detective/doc-detective/commit/aafe60b739a8439ec3c9c7128308c3b45aec836d))
* **extension:** start in one write, and keep the unsaved-edit warning beside errors ([78d8209](https://github.com/doc-detective/doc-detective/commit/78d8209ea3b629dee8215fccb12e8ab172611c24))
* **find:** look up a regex elementAria from Chrome's accessibility tree ([fda064e](https://github.com/doc-detective/doc-detective/commit/fda064e02aca70232019d8e7ce3da2a83cf66d31))
* **find:** look up exact elementAria and elementClass without scanning every element ([a65bc73](https://github.com/doc-detective/doc-detective/commit/a65bc73f4aece40e476bc341d9c818f6f9ff60d9))
* **find:** quote an id or test id that holds a double quote ([aed3f2c](https://github.com/doc-detective/doc-detective/commit/aed3f2c85713bd9a3f88d7c72fc51d4e0cc848fa))
* **inspect:** check every query pattern, and keep the stopped notice ([35d8a4d](https://github.com/doc-detective/doc-detective/commit/35d8a4d10d8be6e6d09d3afc98968c4f989a8d46))
* **inspect:** guard app teardown and tree platform, use async fs, stop enter wait ([657c727](https://github.com/doc-detective/doc-detective/commit/657c7270a6a8c9c8ea511f0c4d4578c92788bfed))
* **inspect:** ignore a byte order mark before the first --stdio request ([27cc1b3](https://github.com/doc-detective/doc-detective/commit/27cc1b3e45fd5b85dd88e87960c38d1891bbf6fb))
* **inspect:** keep --json and --quiet written before `inspect` ([c3e2d4a](https://github.com/doc-detective/doc-detective/commit/c3e2d4a60ac5bf4a5d7efec859733d7d2903d035))
* **inspect:** keep stdout protocol-only under --stdio ([400ef52](https://github.com/doc-detective/doc-detective/commit/400ef5290bdc5ef1e56e482965860db41f154b1a))
* **inspect:** match app selectors in one walk and refuse a bad text pattern ([0d22a88](https://github.com/doc-detective/doc-detective/commit/0d22a886377b0f0a5ebb79e2fefcd2c73a4b4db3))
* **inspect:** never overwrite an --output that appears mid-session ([c6ae545](https://github.com/doc-detective/doc-detective/commit/c6ae5453fc434deae53977baa35c44a5e1403a5c))
* **inspect:** refuse a query with no locator field ([f65ace5](https://github.com/doc-detective/doc-detective/commit/f65ace59273577e29ad24d4cd6fff1a9cbc60cfb))
* **inspect:** write the --stdio BOM as an escape, and check do's title shape ([b6eb8b1](https://github.com/doc-detective/doc-detective/commit/b6eb8b17c86038f2d065eef1c557449800cca2dd))
* **merge:** check each spec's content digest, and widen the comparison warning ([c01e16f](https://github.com/doc-detective/doc-detective/commit/c01e16f2ac191a52a25afe777a1c8f463cf9af1a))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([1b1690b](https://github.com/doc-detective/doc-detective/commit/1b1690b04b294e261b85107ce8daf40cc47c4f71))
* **merge:** check shards by run identity and keep captures reachable ([0955b68](https://github.com/doc-detective/doc-detective/commit/0955b68d296f6c8deb3114985c8fc524753d8734))
* **merge:** don't name config in the different-runs message ([3e74dde](https://github.com/doc-detective/doc-detective/commit/3e74ddef6d8523239defb9abb160d2d8589fe800))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([226c829](https://github.com/doc-detective/doc-detective/commit/226c829b0969c4217cbacda88341bdc57c222f4a))
* **merge:** name read errors in words, and keep the comparison warning at error ([d163f02](https://github.com/doc-detective/doc-detective/commit/d163f02ccb2bb524a803dc180d26ea7244845d30))
* **merge:** name the cause when a results path can't be listed ([373f17f](https://github.com/doc-detective/doc-detective/commit/373f17fa6dbcbc2c4a9a1556e9afc4754070e685))
* **merge:** never take the merged `fixed` count below 0 ([94b76c5](https://github.com/doc-detective/doc-detective/commit/94b76c578d16b4700611a4fdcffad147a6ab74a2))
* **merge:** reserve the run folder exclusively, and tighten two checks ([ef846b7](https://github.com/doc-detective/doc-detective/commit/ef846b7256dbd4d8ba77b1de9f146d551fb5057f))
* **record:** clear a windows field that held text before typing ([aca334c](https://github.com/doc-detective/doc-detective/commit/aca334c9117cfd082ddf6ef60a8f01c4f0e2c843))
* **recorder:** ask before start recording clears the side panel's steps ([e783dd0](https://github.com/doc-detective/doc-detective/commit/e783dd045de7667df5a631ce1ddc8eb6a0a0f270))
* **recorder:** check locators of channel events, and honor a disabled fieldset ([4c21a55](https://github.com/doc-detective/doc-detective/commit/4c21a556e3ca3b910f1b8346c21725887f102c23))
* **recorder:** check locators of events that arrive during the last collection ([297a06c](https://github.com/doc-detective/doc-detective/commit/297a06caf20cf2da6fa517f0ced222266d43e009))
* **recorder:** clean up on sigterm and report an unreachable extension worker ([0995e67](https://github.com/doc-detective/doc-detective/commit/0995e6745a2ab122d91dbc808cf03a5e245417f9))
* **recorder:** close the recorder window when its setup fails ([93c81bc](https://github.com/doc-detective/doc-detective/commit/93c81bc5b72885cfe250dfbd8f890d14201fb259))
* **recorder:** compare token bytes, cap the request body, and catch handler errors ([7a2f0df](https://github.com/doc-detective/doc-detective/commit/7a2f0dfe226d30d19836f1b6213febd8b4533e89))
* **recorder:** copy the session's surface tags into the inspect editor's steps ([886df45](https://github.com/doc-detective/doc-detective/commit/886df452ac53e04f49911ebc7238bc395d268413))
* **recorder:** don't promote a locator that matched two elements when the event happened ([58ed558](https://github.com/doc-detective/doc-detective/commit/58ed558b5edd6a59f8cbae01f82017df487621e3))
* **recorder:** don't record a Windows field's background changes as typing ([a00f106](https://github.com/doc-detective/doc-detective/commit/a00f106070d77b25cfa3cff391aa69b729b28ad9))
* **recorder:** drop a navigation only after a click or enter that navigates by itself ([278aa5a](https://github.com/doc-detective/doc-detective/commit/278aa5a2a9fb0abede524722dcf122ee0b6e1d93))
* **recorder:** drop a navigation only right after the click or enter that caused it ([b59d483](https://github.com/doc-detective/doc-detective/commit/b59d48328da2b5ab92476d003588c7eb7531c59a))
* **recorder:** drop a tap whose handling fails instead of crashing the android capture ([37ea0d7](https://github.com/doc-detective/doc-detective/commit/37ea0d70058d53f62ecd7a144a6accf5d78219f6))
* **recorder:** escape every regex metacharacter in the touchscreen grep ([14beb7d](https://github.com/doc-detective/doc-detective/commit/14beb7dc2b7222eb7e935b95298e5032b544c362))
* **recorder:** find a form's default button among image inputs too ([50c38f8](https://github.com/doc-detective/doc-detective/commit/50c38f8b0f48936ef21f65a7d3dd479dd2d6e83a))
* **recorder:** give inspect screenshots a long-form temp path ([52ee9e1](https://github.com/doc-detective/doc-detective/commit/52ee9e14678daf2f17430fc61dca1e0188fc94fd))
* **recorder:** honor global flags, json output, and the no-overwrite promise ([6f33aca](https://github.com/doc-detective/doc-detective/commit/6f33acacec6b9b4dd3606dde2994d9582946ff57))
* **recorder:** keep a pick click from canceling a pending navigating click ([9920e72](https://github.com/doc-detective/doc-detective/commit/9920e722a9a5def4da78e51ed4fc1c6c14564f5b))
* **recorder:** keep events that arrive while the last locators are checked ([de45776](https://github.com/doc-detective/doc-detective/commit/de457769b2a9171b98ad6d876c8530f06381169e))
* **recorder:** keep every test's kept steps after the checklist ([dc5f91b](https://github.com/doc-detective/doc-detective/commit/dc5f91b3e7136053da1437a0c9c5bef3debb5dbf))
* **recorder:** keep recorded steps collapsed and widen the steps column ([fe9f178](https://github.com/doc-detective/doc-detective/commit/fe9f178e4b4fcd66f3dc40c2dff53ead6c16e3bd))
* **recorder:** keep sent events through a failed drain, and warn when steps may be lost ([990dfac](https://github.com/doc-detective/doc-detective/commit/990dfac7abebc5301d1c2cb71ce4bb41be96e454))
* **recorder:** keep the extension's event queue going after a failed storage write ([64575bb](https://github.com/doc-detective/doc-detective/commit/64575bb805d8a1b93ff686a57fc32f3bcf105e27))
* **recorder:** keep the space after the touchscreen path in the getevent grep ([a28f386](https://github.com/doc-detective/doc-detective/commit/a28f386a68f453c9784fcaf3aacf562dbc5f8fe9))
* **recorder:** keep the token out of the URL and refuse cross-origin API calls ([e12bdb1](https://github.com/doc-detective/doc-detective/commit/e12bdb1a4c20d330078b1165150cf921c826c460))
* **recorder:** locate by text only for interactive roles ([30627c0](https://github.com/doc-detective/doc-detective/commit/30627c0646d7b298ae39ca3bb38a6b4e7d295957))
* **recorder:** map real NovaWindows page source in the inspector tree ([f8b0d53](https://github.com/doc-detective/doc-detective/commit/f8b0d5313b42f4a4610e02e9aafb53e917f57e92))
* **recorder:** mask environment values in the record result line ([960ae85](https://github.com/doc-detective/doc-detective/commit/960ae85d73bdb7a8a42b64a58c2a9773ee1ae682))
* **recorder:** name the cause when an app's target or helper can't start ([5b03082](https://github.com/doc-detective/doc-detective/commit/5b030828576d72a696305d66c30e1098845397a3))
* **recorder:** never close an app the inspector didn't launch ([df4de13](https://github.com/doc-detective/doc-detective/commit/df4de13856a947b22cc6c944edcd39484eee2de6))
* **recorder:** parse a windows page source as a windows tree ([12d5e0c](https://github.com/doc-detective/doc-detective/commit/12d5e0cb4bf3bef1f32a5aa9402cf23561959aa5))
* **recorder:** read a negative `since` from the start of the events ([a342173](https://github.com/doc-detective/doc-detective/commit/a342173e6bef4122b43e03c0f8e890c9471c42af))
* **recorder:** read a windows field's value before keys and on blur ([8fda830](https://github.com/doc-detective/doc-detective/commit/8fda830d051c2083e4d32617711b284691748099))
* **recorder:** read the main display's touchscreen on api 34 emulators ([aa5747d](https://github.com/doc-detective/doc-detective/commit/aa5747d330a22a9eb19a74b56df06256fca98dbe))
* **recorder:** record a field a tap opened without delete keys ([9ed26ea](https://github.com/doc-detective/doc-detective/commit/9ed26ea7b09a89f1412d82bdaf5b440f77d4107a))
* **recorder:** record only the page's window, not the Recorder window ([d8fa2be](https://github.com/doc-detective/doc-detective/commit/d8fa2bed9803dd4e4c9e58499a05a059eedbeec2))
* **recorder:** refuse a touchscreen path that isn't a plain input device ([cf9eaba](https://github.com/doc-detective/doc-detective/commit/cf9eabadddc3a7bba0a9889d2d3ccd6fa07a6e88))
* **recorder:** replay field edits, keyboard focus, and address-bar visits faithfully ([620c4f0](https://github.com/doc-detective/doc-detective/commit/620c4f024307c37322e420cd5287413a5d61425a))
* **recorder:** retry a failed window check instead of ending the recording ([079f824](https://github.com/doc-detective/doc-detective/commit/079f8246fcfe7d1a15f3395de9e5f50d327b697c))
* **recorder:** save events still arriving after the last checks, and say they're unchecked ([29ac309](https://github.com/doc-detective/doc-detective/commit/29ac309219f64ab1092f831f37bff5eba9d8ecf4))
* **recorder:** send events over bidi, follow implicit submission, and retry the last drain ([f155950](https://github.com/doc-detective/doc-detective/commit/f1559500646fe06582bb133bf1e1e9cd0cc0fd3f))
* **recorder:** set a click or enter's navigates flag after the page's handlers run ([29937aa](https://github.com/doc-detective/doc-detective/commit/29937aa6c564524745826d4f0e6b188de22647fa))
* **recorder:** show the in-progress step and refresh the Inspect tab while recording ([83caf49](https://github.com/doc-detective/doc-detective/commit/83caf49a31dea145e92b83782c0b8aea2981ddcc))
* **recorder:** show the recording stopped in the recorder window ([de31ce1](https://github.com/doc-detective/doc-detective/commit/de31ce138db6eaae0f91c489e026a1ed966b5ee9))
* **recorder:** start the inspect window's editor from the kept steps ([99de387](https://github.com/doc-detective/doc-detective/commit/99de387ba412174f4da1deb35becd91b895a3688))
* **recorder:** stop polling and disable save once the spec is saved ([2b9be73](https://github.com/doc-detective/doc-detective/commit/2b9be73db8358a1a1f2a636c17fda215bfd56b80))
* **recorder:** type a recorded `$` as text, not a key token or variable ([d65c7fa](https://github.com/doc-detective/doc-detective/commit/d65c7fa558f9d0c3f5176d8b7cba78f0f377191d))
* **recorder:** wait longer before revoking a saved file's URL ([b596723](https://github.com/doc-detective/doc-detective/commit/b5967232277ed977df9ffb5914dd8c17d89a7087))
* **record:** exit after enter when stdin is a pipe that stays open ([0d82d85](https://github.com/doc-detective/doc-detective/commit/0d82d85095ee8baebdd67f86bc5df4103c848d26))
* **record:** keep watching a windows field when another window raises focus ([561e440](https://github.com/doc-detective/doc-detective/commit/561e4408aed0bebcfb0ce58dbe94d9b978dd3a8a))
* **record:** leave out keys a windows app's type step can't press ([e1f2a4d](https://github.com/doc-detective/doc-detective/commit/e1f2a4d0f31210e85742ebabbf07ac9d1e60158f))
* **record:** let a backlogged windows helper drain before stop kills it ([67bb9c6](https://github.com/doc-detective/doc-detective/commit/67bb9c66001fc7e835cb0c6146cec5347a36f76d))
* **record:** read a windows field's baseline as its focus event arrives ([166d3a4](https://github.com/doc-detective/doc-detective/commit/166d3a49834f7a11c9a8407bcfea60911c49984c))
* **record:** show the windows helper's own error when it can't start ([eb226c8](https://github.com/doc-detective/doc-detective/commit/eb226c8ef9dbb32cc2a1ecf35a62ab11eee0c623))
* **record:** wait for getevent to open the android touchscreen ([e1336df](https://github.com/doc-detective/doc-detective/commit/e1336dfce9905f7831255e17f799d86a3d4af51b))
* **runner:** read getRunner's Appium output so the session keeps answering ([3d3e104](https://github.com/doc-detective/doc-detective/commit/3d3e104c1ed6d2ca1686141882705b15c4e24a48))
* **runtime:** retry the toolchain install's final move while Windows holds the files ([#1189](https://github.com/doc-detective/doc-detective/issues/1189)) ([999f29e](https://github.com/doc-detective/doc-detective/commit/999f29e50ab3166d402686175854439f9dee4456))
* **runtime:** send installer progress to stderr so JIT installs keep stdout clean ([#1190](https://github.com/doc-detective/doc-detective/issues/1190)) ([947c1d1](https://github.com/doc-detective/doc-detective/commit/947c1d11c66a4d31464a22e5728f04f85379f9c9))
* **shard:** break a remote spec's tie on its download name ([62fbfc9](https://github.com/doc-detective/doc-detective/commit/62fbfc9db45bfcdde5972ddf80c734590d8b3a5b))
* **shard:** cut a URL's query without a backtracking regex ([3b61073](https://github.com/doc-detective/doc-detective/commit/3b61073451fde2a2fafd8adefdb0eff69e1ea7db))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([f2fc9c8](https://github.com/doc-detective/doc-detective/commit/f2fc9c8bc8aa6889a12dacb29bb4621bbfff5282))
* **shard:** keep `shard` in results when filters leave no specs ([300e83f](https://github.com/doc-detective/doc-detective/commit/300e83f39c8f1d11894050d836b7e69f0a33841c))
* **shard:** keep a setup-only dry-run plan's specs ([e11d1c5](https://github.com/doc-detective/doc-detective/commit/e11d1c52ec5c0cb498460d8ccc528cbee49474db))
* **shard:** keep the download map through a pre-resolved merge ([ba1ae30](https://github.com/doc-detective/doc-detective/commit/ba1ae30b10a3b333356bf701fea3bb067b4e8633))
* **shard:** keep URL credentials and query out of remote spec IDs ([e7f7632](https://github.com/doc-detective/doc-detective/commit/e7f763234ec87a164a7db976be06832c118afb4a))
* **shard:** key specs by their own file and fold content into `runKey` ([baa133d](https://github.com/doc-detective/doc-detective/commit/baa133d94bbfbeb99d167b38209cd0ef81fef7fd))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([1c8582b](https://github.com/doc-detective/doc-detective/commit/1c8582b2e039e69cf401627c1bdd1689c375cf1a))
* **shard:** refuse a --shard index with leading zeros at the flag ([85844a9](https://github.com/doc-detective/doc-detective/commit/85844a959fadac1babc43a16cbbc077563055bdd))
* **shard:** regenerate references and address review ([8546223](https://github.com/doc-detective/doc-detective/commit/85462234bba533b24c34a2e325dd387edceabcfb))
* **shard:** reject shard numbers past the safe-integer range ([f3b9a1b](https://github.com/doc-detective/doc-detective/commit/f3b9a1be2288b5c3dc9b981c21b06df15eed93c7))
* **shard:** shard before the runtime preflight ([ff52faf](https://github.com/doc-detective/doc-detective/commit/ff52fafdbc9777f18fac1511520216e619447491))
* **shard:** skip browser detection for an empty API shard ([8318fc1](https://github.com/doc-detective/doc-detective/commit/8318fc12e03c6c97761fffd2828aac32013a502a))
* **shard:** skip the running line when the run has no main specs ([e87d698](https://github.com/doc-detective/doc-detective/commit/e87d69801b507de2f0f0e4d86baa3aa07c362444))
* **shard:** tell remote specs apart by query, and digest the parsed text ([4119746](https://github.com/doc-detective/doc-detective/commit/4119746297c42ddc3067278d5fd8eee58edcaa04))
* **surfaces:** read iOS ids from `name`, count exact matches first, and report page-source errors ([3f84308](https://github.com/doc-detective/doc-detective/commit/3f843081963ccd492ded96193c76cc242e59bdc8))
* **type:** press $DELETE$ and $BACKSPACE$ on windows app surfaces ([6d06523](https://github.com/doc-detective/doc-detective/commit/6d06523f56d44ab4fcd45e62a81651cb7c4fc0a0))

### Performance Improvements

* **record:** send only new events on each recorder poll ([424a344](https://github.com/doc-detective/doc-detective/commit/424a344d88b80aa7d4f293cc777bcb80b1e3a465))

## [5.14.0-recorder-editor.1](https://github.com/doc-detective/doc-detective/compare/v5.13.1...v5.14.0-recorder-editor.1) (2026-12-10)

### Features

* **common:** derive test editor fields and messages from the schemas ([b62f3c7](https://github.com/doc-detective/doc-detective/commit/b62f3c74e38ef469f454481bcf34b535aeea9792))
* **common:** export the <dd-test-editor> web component ([ca8e35f](https://github.com/doc-detective/doc-detective/commit/ca8e35fb504b081bd04159dcba3c4d03505f30b8))
* **extension:** open the Recorder in the browser side panel ([c5a7a76](https://github.com/doc-detective/doc-detective/commit/c5a7a7606c6da0b30563a519216798a72b4b6596))
* **recorder:** offer every action, grouped, around the chosen locator ([db760fb](https://github.com/doc-detective/doc-detective/commit/db760fb5a461c9f9b07be43678acd00e95e7629c))
* **recorder:** open the Recorder window beside the page during record ([31905d8](https://github.com/doc-detective/doc-detective/commit/31905d80dfd0451b156920f1fd9d959de290db09))
* **recorder:** pick an element and suggest how to use it in a test ([97d8fd3](https://github.com/doc-detective/doc-detective/commit/97d8fd3b39f3e8c51e6674f5424a8fdaaa967e4c))
* **recorder:** record browser interactions into a test from the CLI and a browser extension ([92e5c85](https://github.com/doc-detective/doc-detective/commit/92e5c8596082221c58382f3239731df3328670df))
* **recorder:** serve the Recorder page from a token-guarded local server ([b82bd59](https://github.com/doc-detective/doc-detective/commit/b82bd593d46c6fe58443c1e63b10b86b139df0eb))

## [5.14.0](https://github.com/doc-detective/doc-detective/compare/v5.13.2...v5.14.0) (2026-12-11)

### Features

* **cli:** add --shard <index/total> ([3a96cba](https://github.com/doc-detective/doc-detective/commit/3a96cba8c37df09f220000a945b05cbe2efda8f7))
* **cli:** add `doc-detective merge` to combine a shard set's results ([dc553c8](https://github.com/doc-detective/doc-detective/commit/dc553c831919cda6285d7db339bd18a044360310))
* **cli:** prefix a shard's verdict with `Shard <index>/<total>:` ([5ea188d](https://github.com/doc-detective/doc-detective/commit/5ea188d65c759d663bc4b9e4361bfb2eb5e2ba87))
* **common:** add `shard` to config_v3 and report_v3 ([853261a](https://github.com/doc-detective/doc-detective/commit/853261aaa044198dc8735a3dfbeef19ba1255a38))
* **common:** add `shards` and per-spec `shardIndex` to results ([9e2f180](https://github.com/doc-detective/doc-detective/commit/9e2f1809c77aeb3a3c6880af561e2fef2a77afbd))
* **core:** add mergeShardResults to combine a shard set's results ([028a500](https://github.com/doc-detective/doc-detective/commit/028a500760cf6d09b2711a9b3af7771eddd8197c))
* **core:** add shard partition helpers ([510e485](https://github.com/doc-detective/doc-detective/commit/510e485a4614ece2e4c0880a63daaada14235c9a))
* **core:** run only this shard's slice with `shard` ([4ecc33d](https://github.com/doc-detective/doc-detective/commit/4ecc33d719e3d176ebe543596c6f645b70f38b96))
* **merge:** refuse shards that ran with different configs ([ff16feb](https://github.com/doc-detective/doc-detective/commit/ff16febb830a466b6ee3a37e34569d2b63962187))
* **shard:** report `specKeys` and `runKey` in a shard's results ([7a35956](https://github.com/doc-detective/doc-detective/commit/7a3595642ff33eebabe39cabe7ba831742a90624))

### Bug Fixes

* **deps:** bump proxy-agent to 8.0.3 and refresh vulnerable lockfile entries ([#1191](https://github.com/doc-detective/doc-detective/issues/1191)) ([689d1aa](https://github.com/doc-detective/doc-detective/commit/689d1aac83160f7b65a0ef11ee6b3b4bd3268eae))
* **merge:** check each spec's content digest, and widen the comparison warning ([c8d42ca](https://github.com/doc-detective/doc-detective/commit/c8d42ca8ebe8596755e7a8c6f64c92de18c7e2cf))
* **merge:** check shard counts against keys, and don't keep a failed key fixed ([9e154c0](https://github.com/doc-detective/doc-detective/commit/9e154c099f44d8a79f40016b763128737e98717c))
* **merge:** check shards by run identity and keep captures reachable ([4f1916e](https://github.com/doc-detective/doc-detective/commit/4f1916ebe809172062b63839e677afb262e727f8))
* **merge:** don't name config in the different-runs message ([c719337](https://github.com/doc-detective/doc-detective/commit/c719337fbce79a03f9de7b8b6e54eee5db9d803c))
* **merge:** don't rebase capture paths from a run folder that isn't absolute here ([ce3c5af](https://github.com/doc-detective/doc-detective/commit/ce3c5afae7935590c7bb957c0366c812a25a8fda))
* **merge:** name read errors in words, and keep the comparison warning at error ([63022cd](https://github.com/doc-detective/doc-detective/commit/63022cd3e011e922e1b9cfe892c9dbc25716d6a3))
* **merge:** name the cause when a results path can't be listed ([7b29a57](https://github.com/doc-detective/doc-detective/commit/7b29a572e940dc7283b07239ca8f5e519058ac1d))
* **merge:** never take the merged `fixed` count below 0 ([d59a066](https://github.com/doc-detective/doc-detective/commit/d59a06605265cad52b7f5a3f92604d31df88c3c0))
* **merge:** reserve the run folder exclusively, and tighten two checks ([9b13fd3](https://github.com/doc-detective/doc-detective/commit/9b13fd3808a54bdae094c7f55fe08b0c2dd18cc2))
* **shard:** break a remote spec's tie on its download name ([c795273](https://github.com/doc-detective/doc-detective/commit/c7952737433a9b49323c95a3545254519c67b22b))
* **shard:** cut a URL's query without a backtracking regex ([0f01f4a](https://github.com/doc-detective/doc-detective/commit/0f01f4a4b5ad60248fb835caafc8a3b3cf1e7bc2))
* **shard:** generate a remote spec's ID from its URL, not its temp path ([cf1ce9c](https://github.com/doc-detective/doc-detective/commit/cf1ce9c53b62107ad59418be26a523ec003d7d80))
* **shard:** keep `shard` in results when filters leave no specs ([079fa54](https://github.com/doc-detective/doc-detective/commit/079fa545cc85fa5922c84378e6ac145d56c535af))
* **shard:** keep a setup-only dry-run plan's specs ([afa381d](https://github.com/doc-detective/doc-detective/commit/afa381d76432f59f163920cbeae8427ff604d530))
* **shard:** keep the download map through a pre-resolved merge ([7c25925](https://github.com/doc-detective/doc-detective/commit/7c259258e01e00fbcc05a7e26f669242ab207b1c))
* **shard:** keep URL credentials and query out of remote spec IDs ([0d8236e](https://github.com/doc-detective/doc-detective/commit/0d8236e4b18afeb25870e5086538baded77e1d65))
* **shard:** key specs by their own file and fold content into `runKey` ([f5fc1fd](https://github.com/doc-detective/doc-detective/commit/f5fc1fd08f4f8a8ff6a0fa36c61e8185e4804585))
* **shard:** log an unreadable spec's empty digest, and trust a presharded slice ([dd896cd](https://github.com/doc-detective/doc-detective/commit/dd896cd7f6f771e65a3b00a8aa6338c29496a9f2))
* **shard:** refuse a --shard index with leading zeros at the flag ([5645754](https://github.com/doc-detective/doc-detective/commit/56457544615286dab63186db8c145814bad57c65))
* **shard:** regenerate references and address review ([04fd761](https://github.com/doc-detective/doc-detective/commit/04fd761b34674dc1a8ac646bf81104452872ed66))
* **shard:** reject shard numbers past the safe-integer range ([04caca5](https://github.com/doc-detective/doc-detective/commit/04caca5c669120c55c5dfea4557be9a7cf539b8e))
* **shard:** shard before the runtime preflight ([a596bdd](https://github.com/doc-detective/doc-detective/commit/a596bdd7ccb31d42abd9e79cbc589717a37b6679))
* **shard:** skip browser detection for an empty API shard ([1441f96](https://github.com/doc-detective/doc-detective/commit/1441f96bb7dbf3f703ebfe4c17e5e883b420b0af))
* **shard:** skip the running line when the run has no main specs ([b7422a6](https://github.com/doc-detective/doc-detective/commit/b7422a61bf60dc14e94b58af503afa72c240d67b))
* **shard:** tell remote specs apart by query, and digest the parsed text ([fd17332](https://github.com/doc-detective/doc-detective/commit/fd17332c4bec9f75385ad7787f4e04bb19a36d77))

## [5.13.2](https://github.com/doc-detective/doc-detective/compare/v5.13.1...v5.13.2) (2026-12-11)

### Bug Fixes

* **apps:** never close or restart an app the run didn't launch ([423bbd4](https://github.com/doc-detective/doc-detective/commit/423bbd4e8808881eb4471df7fb67bbeb483fad5a))
* **container:** keep Windows build errors intact, and test bash offline ([76d31ef](https://github.com/doc-detective/doc-detective/commit/76d31ef34759b0a09cbf36ccc6477ccfac9ac6fe))
* **container:** keep Windows build errors intact, and test bash offline ([1875f8c](https://github.com/doc-detective/doc-detective/commit/1875f8c5028b6fddb8cb17d15f94398da4598772))
* **container:** keep Windows build errors intact, and test bash offline ([82a3eb4](https://github.com/doc-detective/doc-detective/commit/82a3eb40e2a4a94dc94434bef6f6918610f8a45b))
* **container:** keep Windows build errors intact, and test bash offline ([50d4465](https://github.com/doc-detective/doc-detective/commit/50d4465130ebefc5bff38fef0d6d232d77653978))
* **container:** keep Windows build errors intact, and test bash offline ([50d605c](https://github.com/doc-detective/doc-detective/commit/50d605c2f9586f9fb97410e03a3cea42c8331434))
* **container:** keep Windows build errors intact, and test bash offline ([5aa2d62](https://github.com/doc-detective/doc-detective/commit/5aa2d6216947f47453db4d51758489e3e7cbcc43))
* **routing:** bind guard variables as data, not expression source ([8d1557c](https://github.com/doc-detective/doc-detective/commit/8d1557cf97baa9f56d453055787bfc6ff7852db5))
* **routing:** substitute environment variables in guard conditions ([2552d5e](https://github.com/doc-detective/doc-detective/commit/2552d5e9e7d382d0aa96373d26d2c46e1b5d4065))
* **surfaces:** keep attach caps when driverOptions nest them in appium:options ([0922a3a](https://github.com/doc-detective/doc-detective/commit/0922a3af57b47c39ea4e2bb6d5ab9fb66d010eac))
* **surfaces:** keep the macOS attach caps when driverOptions override them ([4ba0c2f](https://github.com/doc-detective/doc-detective/commit/4ba0c2f60ac5a217cfbb7291f45fd15380db9fba))
* **surfaces:** keep the Windows idle timeout off when driverOptions set one ([1e9308c](https://github.com/doc-detective/doc-detective/commit/1e9308cffb9ed94b091ccca7835ed7aac2ce518c))
* **surfaces:** stop Appium's idle timeout from closing an attached window ([0b4a087](https://github.com/doc-detective/doc-detective/commit/0b4a08755bcd8c918992d0c310c0eb41f8f44db6))

### Reverts

* keep [#1185](https://github.com/doc-detective/doc-detective/issues/1185) out of main until the recorder branch lands ([dffe22b](https://github.com/doc-detective/doc-detective/commit/dffe22b01d309e9da16b415e4294ee6bbe26665f))

## [5.13.1](https://github.com/doc-detective/doc-detective/compare/v5.13.0...v5.13.1) (2026-12-10)

### Bug Fixes

* **record:** keep the requested viewport as the held size if the read fails ([5de7c12](https://github.com/doc-detective/doc-detective/commit/5de7c126b583634f16f42f569999184ecf326184))
* **record:** take the held size from the hold itself ([e76230b](https://github.com/doc-detective/doc-detective/commit/e76230b577038520a83c5e511d1d6208d6360230))
* **record:** wait for Chrome's sharing bar to leave before shrinking the window ([be5e9e9](https://github.com/doc-detective/doc-detective/commit/be5e9e943b954221c6fc837abe66d5fbacc10881))
* **record:** wait on the page's realized size under the sharing bar ([8337596](https://github.com/doc-detective/doc-detective/commit/8337596fe6c6a80d3e7fb119627c379b9c2f2b51))

## [5.13.0](https://github.com/doc-detective/doc-detective/compare/v5.12.0...v5.13.0) (2026-12-10)

### Features

* **runShell:** run commands in a live cmd surface ([ed3dd81](https://github.com/doc-detective/doc-detective/commit/ed3dd8105b3e7f712bb799bca848beba7f0770e4)), closes [#1180](https://github.com/doc-detective/doc-detective/issues/1180)
* **runShell:** run runShell and runCode steps in a live shell surface ([4ccf121](https://github.com/doc-detective/doc-detective/commit/4ccf1211a885bdf39b117af7ee085dadc9f3df96))
* **schema:** add the includeSteps step and $$with references ([03acd5f](https://github.com/doc-detective/doc-detective/commit/03acd5fa4553665b6446abf2bcd99c52de794d93))
* **tests:** accept inline steps in a test's before and after ([#1165](https://github.com/doc-detective/doc-detective/issues/1165)) ([53a9a8e](https://github.com/doc-detective/doc-detective/commit/53a9a8eb4413afb4cef4d3a5bdb9dd4ad499699c))
* **tests:** include another test's steps with includeSteps ([b78d3a4](https://github.com/doc-detective/doc-detective/commit/b78d3a48d8a6a8899124130c795abafd121c25ce)), closes [#213](https://github.com/doc-detective/doc-detective/issues/213)

### Bug Fixes

* **routing:** bind environment variables as data in conditions ([#1162](https://github.com/doc-detective/doc-detective/issues/1162)) ([83305ff](https://github.com/doc-detective/doc-detective/commit/83305ff11fabe9f7dd3b2195e211557d9655f616))
* **runCode:** keep code in the live shell when an override sets only `file` ([48cb270](https://github.com/doc-detective/doc-detective/commit/48cb270438c99c7ed3f45524105236cbf4366f30))
* **runCode:** pass the requires env to code run in a live shell ([7f512d9](https://github.com/doc-detective/doc-detective/commit/7f512d9c87d80afbe4b05c7db7064d4a652ce40d))
* **runShell:** address review on live shell surfaces ([52994a0](https://github.com/doc-detective/doc-detective/commit/52994a074491c584ce2fec8a0d6dcda297d10fd3))
* **runShell:** apply requires toolchains in the live shell itself ([228c4b6](https://github.com/doc-detective/doc-detective/commit/228c4b6bf3ab9f0c2034b99f9e2b622833fdf2d0))
* **runShell:** clearer message for an exited live shell, and review nits ([0e54cb9](https://github.com/doc-detective/doc-detective/commit/0e54cb99cbb762ca20e2a6d2e6b6bf23bd010e4b))
* **runShell:** don't fail a live cmd step over its temp folder ([163a36c](https://github.com/doc-detective/doc-detective/commit/163a36c1df772c204c46d438999ab5e16860ec25))
* **runShell:** fail at once when a live shell's stdin write fails ([6bc6357](https://github.com/doc-detective/doc-detective/commit/6bc6357e38a381423c2eb4191e366e9d885b83f5))
* **runShell:** fail cleanly when a live shell exits during the write ([b4c3e8f](https://github.com/doc-detective/doc-detective/commit/b4c3e8f610445accce2cef2edb9c7e5996b385b3))
* **runShell:** harden live shell runs from review ([e3bb3cd](https://github.com/doc-detective/doc-detective/commit/e3bb3cdd306f6042d26d7a677cef143b218ba875))
* **runShell:** keep a live cmd step from hanging on a quote in env or % in the temp path ([e195178](https://github.com/doc-detective/doc-detective/commit/e1951786b71c6e3c74b469f0478c1b1f3a01c3af))
* **runShell:** keep a live cmd step from hanging on a syntax error or long PATH ([38af744](https://github.com/doc-detective/doc-detective/commit/38af74493f13c7b41c74b4c561fb338320a2fd65))
* **runShell:** keep live shell state under `requires`, and review fixes ([1143b1c](https://github.com/doc-detective/doc-detective/commit/1143b1caaa1d64ac21ea237266e621ce6f682dc2))
* **runShell:** kill a timed-out command's process group on POSIX ([fd3c4f0](https://github.com/doc-detective/doc-detective/commit/fd3c4f01b01aec55f0115c9979df41cbd8880506))
* **runShell:** remove the live shell temp folder if the command file can't be written ([f498d42](https://github.com/doc-detective/doc-detective/commit/f498d42c8672eddaeab49904349b4cbc25d1e5f7))
* **runShell:** report a live cmd command's real exit code and keep echo out of stdout ([dcc26d4](https://github.com/doc-detective/doc-detective/commit/dcc26d4a16fb8fc0d38d0e0239faababb3829a5d))
* **runShell:** scan live shell chunks without copying, and use the platform PATH separator ([d4753fd](https://github.com/doc-detective/doc-detective/commit/d4753fdd83c57e3011f830cf2a6c7575b0fb485e))
* **runShell:** stop a command and its children when its timeout passes ([93089b8](https://github.com/doc-detective/doc-detective/commit/93089b81cda4ba1e7530a5acbeb6ed98fa2cd966))
* **runShell:** stop a live shell whose stdin refuses a write ([ae2a4c7](https://github.com/doc-detective/doc-detective/commit/ae2a4c7d1344c650fd0cb077152be5fb1bbfc560))
* **runShell:** stop a live shell whose stdin write failed before deregistering it ([bf5b348](https://github.com/doc-detective/doc-detective/commit/bf5b34838ae01fa2add634e816fe7e2bd4bc882f))
* **runShell:** stop timed command groups on SIGINT for every caller ([24b936c](https://github.com/doc-detective/doc-detective/commit/24b936cb691ade5c7080048cbaa2289ab4775925))
* **runShell:** untrack a timed group on close and swallow only pipe-destroy errors ([787c72e](https://github.com/doc-detective/doc-detective/commit/787c72e207338ef3f37c933551ebcc2a5be8fd17))
* **tests:** close includeSteps gaps from review ([cef007b](https://github.com/doc-detective/doc-detective/commit/cef007b92427e9f10efa2967c19febe745cd0cce))
* **tests:** forget earlier includes when parseTests reuses a config ([a68e0d4](https://github.com/doc-detective/doc-detective/commit/a68e0d4a62db9cc3768f3571f62419551de1845d))
* **tests:** keep includes' step IDs, records, and payloads right ([3d35162](https://github.com/doc-detective/doc-detective/commit/3d351626aadfc0aaebfe23c28472c1f614c6e8fc))
* **tests:** name every $$with key in a test nothing includes ([9dd88c5](https://github.com/doc-detective/doc-detective/commit/9dd88c5ccbc9a85dde99dd9138c03af4e4e320c8))
* **tests:** name every missing or unused with key at once ([ffb6c1a](https://github.com/doc-detective/doc-detective/commit/ffb6c1a62bc27f54591ca223f54202348eb755a1))
* **tests:** reject a second action beside includeSteps ([c358cde](https://github.com/doc-detective/doc-detective/commit/c358cde15d285d5368b69fca56a1b9b97a87feae))
* **tests:** rename included step IDs as a run reads them ([77a1e1b](https://github.com/doc-detective/doc-detective/commit/77a1e1b85ea52cf1d6b63dc3ecd8fe0b2ad6450f))
* **tests:** route included step renames as a run would ([e86d867](https://github.com/doc-detective/doc-detective/commit/e86d867648b50d4be6329feda7cdaca73fd08e43))
* **tests:** scan only steps for $$with, and share list helpers ([29b5123](https://github.com/doc-detective/doc-detective/commit/29b512371d477adfb16cadcd94371d6cbe6343c0))

### Performance Improvements

* **common:** compile each reference pattern once ([046e113](https://github.com/doc-detective/doc-detective/commit/046e1136e9615b10b39e4a7c2bf74327188c054c))

## [5.13.0-inline-before-after.1](https://github.com/doc-detective/doc-detective/compare/v5.12.0...v5.13.0-inline-before-after.1) (2026-12-09)

### Features

* **tests:** accept inline steps in a test's before and after ([77e820d](https://github.com/doc-detective/doc-detective/commit/77e820d29fb62a10f5a02a033fcb6bf2b3e3ab04))

### Bug Fixes

* **tests:** drop an invalid inline step like a file's, and add an inline example ([f494c29](https://github.com/doc-detective/doc-detective/commit/f494c29084c778998493d051b231db1467f35e6e))

## [5.12.0](https://github.com/doc-detective/doc-detective/compare/v5.11.2...v5.12.0) (2026-12-08)

### Features

* **audit:** count runCode's languages and codeLanguages keys as runnable ([4bcb9e6](https://github.com/doc-detective/doc-detective/commit/4bcb9e62e1fb7a8e3e42995309ac01b2ac4a6189))
* **config:** add codeToolchains and codeLanguages tools ([ed713db](https://github.com/doc-detective/doc-detective/commit/ed713db11b6ec13cbc8a025c536bde6a460f9c30))
* **install:** add install languages for runCode toolchains ([68de656](https://github.com/doc-detective/doc-detective/commit/68de65662aaa7dd152d4c0c800243e58b7e02b1f))
* **report:** classify toolchain download failures as environment ([437e47f](https://github.com/doc-detective/doc-detective/commit/437e47f246dea47168a9757f0b02c7933508dfd7))
* **requires:** download a missing command's pinned toolchain ([499e524](https://github.com/doc-detective/doc-detective/commit/499e524feaf9d4efa0c59a49ef5c86ee1475efd0))
* **runCode:** accept any language name and add codeLanguages config ([f8b810e](https://github.com/doc-detective/doc-detective/commit/f8b810ef9cab17979e02b564ee8c8e8dc4c03f4b))
* **runCode:** add the language table ([8996b0f](https://github.com/doc-detective/doc-detective/commit/8996b0f6b8280681ba1f1019c628c115a151a306))
* **runCode:** get a missing toolchain with codeToolchains ([0b474e0](https://github.com/doc-detective/doc-detective/commit/0b474e05ec05102e753053b7240b7cbbd3769b9c))
* **runCode:** run every built-in language through the table, compiling first ([056e215](https://github.com/doc-detective/doc-detective/commit/056e21548239b75a1ebf7532a1a532e34a5961e6))
* **runShell:** accept an internal env for toolchains ([5c6c878](https://github.com/doc-detective/doc-detective/commit/5c6c878dcfe8793beb64438442523c094596f5c7))
* **runtime:** download a missing runCode toolchain into the cache ([5e7c8c0](https://github.com/doc-detective/doc-detective/commit/5e7c8c00d9f36af2cb38b633c8de5ac30302a3d5))
* **runtime:** install unpinned toolchains with a pinned mise ([ddbe496](https://github.com/doc-detective/doc-detective/commit/ddbe496f70d13803ad736829b067be31c8864a2f))

### Bug Fixes

* **container:** keep Windows build errors intact, and test bash offline ([3ce06cd](https://github.com/doc-detective/doc-detective/commit/3ce06cd0aa6bf6921789e313a7a0fb0b464b951d))
* **record:** clean up the whole browser attempt before retrying ([e8adf2e](https://github.com/doc-detective/doc-detective/commit/e8adf2ee3496dac668c8c5d4312e3dc15e83d378))
* **record:** close the recorder tab only after switching to it ([13a64bf](https://github.com/doc-detective/doc-detective/commit/13a64bf160b75353f3cf4210bb713b0f46eb1130))
* **record:** fail the step when a recording can't start, not the context ([254a42f](https://github.com/doc-detective/doc-detective/commit/254a42f675082871aed1b54701debccf61a8aad4))
* **record:** retry a recording start once after a runtime error ([7345b0c](https://github.com/doc-detective/doc-detective/commit/7345b0c7e4bd33c44bb3bd4fa33cb217691c896c))
* **runCode:** count Windows's own PowerShell in `install languages` ([382e625](https://github.com/doc-detective/doc-detective/commit/382e6254bef9dc969530d3dcf2674c617d592467))
* **runCode:** derive the mise fallback versions from the pins ([f9ba68a](https://github.com/doc-detective/doc-detective/commit/f9ba68ae1c40ed317dd27ee44b06a76f7de86865))
* **runCode:** detect compile timeouts through a shared constant and guard the version probe ([141d0c6](https://github.com/doc-detective/doc-detective/commit/141d0c68e583d788c2a6d540e9660f994d896526))
* **runCode:** don't let `--force` join an install already under way ([8d62e7e](https://github.com/doc-detective/doc-detective/commit/8d62e7ece5955f5b6311e08fdad9a89478b20119))
* **runCode:** export after declarations and update runBrowserScript's runCode mention ([f476dd4](https://github.com/doc-detective/doc-detective/commit/f476dd473e86cc602dd571831e6ee5af197001ca))
* **runCode:** find an installed mise tool by its full version folder too ([a94f67b](https://github.com/doc-detective/doc-detective/commit/a94f67b5a4bab65630d55eea0d1ceef915657008))
* **runCode:** give Kotlin's jar its own placeholder so a quoted temp path holds ([f8156cb](https://github.com/doc-detective/doc-detective/commit/f8156cbb6c68a6c98cc1336285e01256bcceba96))
* **runCode:** give mise install 30 minutes, and install when the offline env fails ([b9bc401](https://github.com/doc-detective/doc-detective/commit/b9bc40129ffd7eb204a6516da8d18b4c3e49ae0a))
* **runCode:** ignore Java string and char literals when finding classes and main ([15a9605](https://github.com/doc-detective/doc-detective/commit/15a9605ab38ae8e9f929ca23b288c19984c2d825))
* **runCode:** leave a tool out of the mise fallbacks when its pin is missing ([4e48d9c](https://github.com/doc-detective/doc-detective/commit/4e48d9c15bfe947466e0efeca6c41bf8ab8d5484))
* **runCode:** read Java comments and literals in one linear pass ([070fb2a](https://github.com/doc-detective/doc-detective/commit/070fb2a98a0062070b5630dc5436be693101edc6))
* **runCode:** require Java 11 for source-file mode ([3dcd3c9](https://github.com/doc-detective/doc-detective/commit/3dcd3c93be5efd974bb80acc23e53ff285fb603f))
* **runCode:** resolve installed mise tools offline ([1b60bd2](https://github.com/doc-detective/doc-detective/commit/1b60bd23f46655d20f95e6219c81b9d5d4ef9ae2))
* **runCode:** run Java's main class, fix the C fixture, and address CodeRabbit ([5ee7052](https://github.com/doc-detective/doc-detective/commit/5ee7052f59f935f106ef6c4dde658330ccc93c4e))
* **runCode:** run the top-level Java class that holds main, static or instance ([6d7fed4](https://github.com/doc-detective/doc-detective/commit/6d7fed4a8f0f02ea5f2a4b694877453150f0379a))
* **runCode:** run Windows PowerShell by its path under managed ([da3ef10](https://github.com/doc-detective/doc-detective/commit/da3ef102605e20576402d049ac7bffa42e569952))
* **runCode:** say when `install languages` found a toolchain already there ([7b095e1](https://github.com/doc-detective/doc-detective/commit/7b095e1b8fe779d1f89cc3fa08591aaa3ef82288))
* **runCode:** strip Java comments in linear time and shorten ADR sentences ([9312439](https://github.com/doc-detective/doc-detective/commit/9312439045ddfbec23e04fddcc9711099f1ab2ed))
* **runCode:** strip Java line comments without a regex ([b8c60e1](https://github.com/doc-detective/doc-detective/commit/b8c60e13591118ec8951bd35b086b95cf8a0da9f))
* **runCode:** use an installed mise tool without going online ([41ec6a3](https://github.com/doc-detective/doc-detective/commit/41ec6a3b8d6d12205e59dba60a93f4463e104d4a))
* **runCode:** use Doc Detective's node only under managed toolchains ([f1cb343](https://github.com/doc-detective/doc-detective/commit/f1cb34308e8aab9874aa756a6e75fe54c2ce8df0))
* **runShell:** keep an orphaned PTY agent from starting the command ([389e35e](https://github.com/doc-detective/doc-detective/commit/389e35ed235b67adc65480aea929aa77248be1c4))
* **runShell:** retry a failed PTY spawn once before skipping ([3a3209a](https://github.com/doc-detective/doc-detective/commit/3a3209ac573d75456793a73b455bbfed7f7ab8ee))
* **runShell:** retry a failed PTY spawn only on Windows ([5e2bf8c](https://github.com/doc-detective/doc-detective/commit/5e2bf8c6130b155dc6b05ec14d1f1fa331456250))
* **runShell:** stop an orphaned Windows PTY agent from crashing the run ([73c9d6e](https://github.com/doc-detective/doc-detective/commit/73c9d6e90a1542ac571aa7a153c24900db3eddc9))
* **toolchains:** address review of toolchain downloads ([a607406](https://github.com/doc-detective/doc-detective/commit/a607406e12b7108afd3a92e0caee706c7303a1ea))
* **toolchains:** force Kotlin's Java too, and name a deleted copy's path ([253588e](https://github.com/doc-detective/doc-detective/commit/253588e6a72913026922ce07d99f6cb1becc656d))
* **toolchains:** keep tar on PATH when hiding a command in fixtures ([f9194c1](https://github.com/doc-detective/doc-detective/commit/f9194c1227456e71c025be63b3ff73c7fc3ffadd))
* **toolchains:** keep Windows PowerShell under managed, and fingerprint every asset ([b912993](https://github.com/doc-detective/doc-detective/commit/b912993bedfe63307d25b17f46e4e5ee9c058609))
* **toolchains:** recheck a remembered toolchain whose executable is gone ([27e3378](https://github.com/doc-detective/doc-detective/commit/27e3378448c9228a698ad3a583c17022add8f13f))
* **toolchains:** recheck Kotlin's Java, keep managed PowerShell, and cache mise's Rust ([592cff8](https://github.com/doc-detective/doc-detective/commit/592cff8be17e5fd312e9696df77ee16404c71600))
* **toolchains:** reinstall a cached toolchain that's missing a command ([813d0cf](https://github.com/doc-detective/doc-detective/commit/813d0cf3b92a4fd7aeca05e54feb86cb1bea375f))
* **toolchains:** remember Zig and Linux Rust, whose commands carry arguments ([56a6742](https://github.com/doc-detective/doc-detective/commit/56a6742cca80e94ccd843b71e491a9075e15272a))
* **toolchains:** stamp each cached toolchain with its pin ([c061723](https://github.com/doc-detective/doc-detective/commit/c0617234e0d372710c4970260eb7aa3664493266))
* **totp:** wait until the wall clock is in the fresh window ([d3fb64e](https://github.com/doc-detective/doc-detective/commit/d3fb64e6e6c0a54a0af6957dbb090c945193d9d1))

## [5.11.2](https://github.com/doc-detective/doc-detective/compare/v5.11.1...v5.11.2) (2026-12-08)

### Bug Fixes

* **detection:** keep one paragraph when pairing code spans again ([ca26b9d](https://github.com/doc-detective/doc-detective/commit/ca26b9d90fca8029cedd8a756b0d623534291884))
* **detection:** pair code spans again after a lone backtick ([e91e0ca](https://github.com/doc-detective/doc-detective/commit/e91e0ca48364c599c70a979538d093709c50eb32))
* **detection:** skip statements in Markdown inline code ([f64984e](https://github.com/doc-detective/doc-detective/commit/f64984e7eb5cfab8c61475763198d42d3e604792))
* **find:** match element text that CSS text-transform changes ([c78b84d](https://github.com/doc-detective/doc-detective/commit/c78b84da38a9617da548423238f2a89b022b4d54))

## [5.11.1](https://github.com/doc-detective/doc-detective/compare/v5.11.0...v5.11.1) (2026-12-04)

### Bug Fixes

* **mockRequest:** pause only the requests a mock can match in Chrome ([7e573b3](https://github.com/doc-detective/doc-detective/commit/7e573b3143c5f66b015996d75d5ec784263985a7))

## [5.11.0](https://github.com/doc-detective/doc-detective/compare/v5.10.0...v5.11.0) (2026-12-04)

### Features

* **find:** act on elements inside iframes with a frame field ([8601a1d](https://github.com/doc-detective/doc-detective/commit/8601a1d7104d3ee6ca1e8e7ec66e44e91cc9770e))
* **find:** show an off-screen frame before entering it ([8f78932](https://github.com/doc-detective/doc-detective/commit/8f78932541918fcc4bdba33ab2c871cfc2d01461))
* **upload:** set a file input's files with an upload action ([c89587e](https://github.com/doc-detective/doc-detective/commit/c89587efca357f54473ce612ba6758e3abd69a68)), closes [#957](https://github.com/doc-detective/doc-detective/issues/957)

### Bug Fixes

* **audit:** keep code text, read tables, and match encoded image paths ([ec4193c](https://github.com/doc-detective/doc-detective/commit/ec4193cfbba3623a2d66adf11c6eeccbe57936b8))
* **audit:** read an item's text one Markdown block at a time ([3ba4a47](https://github.com/doc-detective/doc-detective/commit/3ba4a47fe0a79b9dd502d0879984ad8b089f10e9))
* **audit:** read code spans and image paths the way authors write them ([5a569eb](https://github.com/doc-detective/doc-detective/commit/5a569eb17804e47e630312a2c7385b597baa0a97))
* **find:** hide a secret in the page that receives it ([d34ec3b](https://github.com/doc-detective/doc-detective/commit/d34ec3b494c0cc91cbc2932fe3bdfbe4d39544ea))
* **find:** print why the browser couldn't enter a frame ([f7dd111](https://github.com/doc-detective/doc-detective/commit/f7dd111e9c0d6d970f670cefa77267eac2941f34))
* **recording:** run one screen capture at a time on macOS ([454be7a](https://github.com/doc-detective/doc-detective/commit/454be7aad701d5f67b1f4b54aaee25bb043934c4))
* **upload:** fail the step when a file can't be checked ([4831ff8](https://github.com/doc-detective/doc-detective/commit/4831ff82a5004c2d294bcc0dc987b617be8532e2))

## [5.10.0](https://github.com/doc-detective/doc-detective/compare/v5.9.0...v5.10.0) (2026-12-03)

### Features

* add audit subcommand ([7f2f6fb](https://github.com/doc-detective/doc-detective/commit/7f2f6fb7d0f1b1affdae350aaa895903fc25f90c))
* **audit:** count a list as a procedure when half its items are instructions ([3057013](https://github.com/doc-detective/doc-detective/commit/3057013d2ba743c8fe0f086d9cbc01542bcb6de9))
* **audit:** count a list when a third of its items are instructions ([ee12636](https://github.com/doc-detective/doc-detective/commit/ee12636a95f46f4a9814f9c4ef09c9868526e72d))
* **audit:** credit procedure steps inside a test that has a step ([d5a94f8](https://github.com/doc-detective/doc-detective/commit/d5a94f85cfe9a299238a421aa0d2ef3ee59c963b))
* **audit:** tell the reader how to cover a step or flag a false positive ([371e16a](https://github.com/doc-detective/doc-detective/commit/371e16af4303395a6c7fb9d6d683289e5ef1dc99))

### Bug Fixes

* **audit:** apply the unsafe rule to spec link and screenshot matches ([391b8d7](https://github.com/doc-detective/doc-detective/commit/391b8d778dfadb1686fcf9a07e9abd54dc1dc45d))
* **audit:** check templates once per file type, and lead with custom notes ([1a1276c](https://github.com/doc-detective/doc-detective/commit/1a1276c43f9849ff42883368a71cb732180ac791))
* **audit:** give each syntax its own key in the guidance ([2ab71ec](https://github.com/doc-detective/doc-detective/commit/2ab71ec601e87adcf4101f3a9832c734015894ff))
* **audit:** give every syntax in a run a unique key ([db84317](https://github.com/doc-detective/doc-detective/commit/db8431709978cde4a315a00f59fef1bd5121e5b5))
* **audit:** keep a custom file type custom when it's named like a built-in ([47ab260](https://github.com/doc-detective/doc-detective/commit/47ab260b4920b553ebf20d6b9a6f3f412c954925))
* **audit:** keep a URL's password when its username is empty ([cdc2ccc](https://github.com/doc-detective/doc-detective/commit/cdc2ccc0be4b7f447abf8a0fa6196dd7887d491f))
* **audit:** keep arrows in an item's text ([ba69559](https://github.com/doc-detective/doc-detective/commit/ba695598ddbcb2f2cf23d27833fbaba08323d64a))
* **audit:** keep the reading after each comma opener ([ab59025](https://github.com/doc-detective/doc-detective/commit/ab590258b0b34c3ec2860281d85fcdc9ec77150c))
* **audit:** keep URL credentials and drop unpaired comment markers ([1b2c910](https://github.com/doc-detective/doc-detective/commit/1b2c9107868bfbed6c705ee6714720328e7f3b37))
* **audit:** keep verbs and AsciiDoc items the list finder dropped ([714044c](https://github.com/doc-detective/doc-detective/commit/714044ca4589cff94d3ffaaf023b80ccaa8315e1))
* **audit:** keep word breaks, attached text, and code attributes ([087b5f3](https://github.com/doc-detective/doc-detective/commit/087b5f36b6d9eb54786c8d704c5839bc4ef5d902))
* **audit:** mask the report, gate ID credit, and exit 2 on spec-only input ([25dde0e](https://github.com/doc-detective/doc-detective/commit/25dde0e2958c69733674f78143c870611613b335))
* **audit:** match the runner on capture paths and disabled steps ([31a613f](https://github.com/doc-detective/doc-detective/commit/31a613f7aebc0c59f62f7c1601bc6f67f67e53b3))
* **audit:** read `-` from stdin, as run and validate do ([ae6972c](https://github.com/doc-detective/doc-detective/commit/ae6972c0427517d53db6f4131e2321dbc6508b4f))
* **audit:** read a bold verb with no label punctuation as the step ([6b8d86c](https://github.com/doc-detective/doc-detective/commit/6b8d86c53ef2908db8b484c78725180b142ef711))
* **audit:** read a sentence without its adverb after every opener ([fe16ab8](https://github.com/doc-detective/doc-detective/commit/fe16ab884a50e38ffe7892bb6623ae0013804d70))
* **audit:** read an item's text past a blank title or a code block ([1bcf0e9](https://github.com/doc-detective/doc-detective/commit/1bcf0e9d00bf04fb997d9ccf5444d1a6193809a8))
* **audit:** read bold-led items as terms and handle adverbs and re- verbs ([b42c12b](https://github.com/doc-detective/doc-detective/commit/b42c12b679d92c800282c7771062cf3389094504))
* **audit:** render the text report before masking it ([2604b5f](https://github.com/doc-detective/doc-detective/commit/2604b5f7a43cf58b61f9dd175c4eab5548ec6971))
* **audit:** show only the guidance the report needs ([81f6c7a](https://github.com/doc-detective/doc-detective/commit/81f6c7a87944501dbd94652ea225942198b2228b))
* **audit:** skip a file audit can't read, and cover AsciiDoc block tags ([8029763](https://github.com/doc-detective/doc-detective/commit/802976398383a234b906855bf281771b628874f8))
* **audit:** skip AsciiDoc literal paragraphs, and read only <code> inside <pre> ([3063e79](https://github.com/doc-detective/doc-detective/commit/3063e793ff7d650aeb9850f92ee74ecb3e5c4ff1))
* **audit:** strip a sequence word behind a comma opener ([b94b964](https://github.com/doc-detective/doc-detective/commit/b94b964db7d1e21c3b7f0bc6a720162a3fce1c41))
* **audit:** strip every comment from an item's text ([d154519](https://github.com/doc-detective/doc-detective/commit/d15451921861f87bb41ece427f9e3c9fc723ffa3))
* **audit:** strip whole emoji sequences and (Optional) before a bold lead-in ([c49df3c](https://github.com/doc-detective/doc-detective/commit/c49df3cd549132b7cf7263cdd8fa19ebd2bc8c00))
* **audit:** tighten procedure and link coverage ([22df3ad](https://github.com/doc-detective/doc-detective/commit/22df3adeab089a573b077c2ae7e1445ef8706e37))
* **autoRecord:** apply the CI default to pre-resolved tests ([3699ef9](https://github.com/doc-detective/doc-detective/commit/3699ef9daeaa32a80007f87cedefdf4ffb7e14a7))
* **autoRecord:** default to off in CI when unset ([bc163fa](https://github.com/doc-detective/doc-detective/commit/bc163fa7538287ce99f4b2ffde77fea9f91a0caf))
* **core:** keep fetched files away from concurrent temp sweeps ([568a5b1](https://github.com/doc-detective/doc-detective/commit/568a5b1ba802b78385d506604c715e96034319c6))
* **core:** keep remote inputs' generated IDs stable ([ef58e98](https://github.com/doc-detective/doc-detective/commit/ef58e989e62acf3ed7f9414a0095181afd83d6c1))
* **goTo:** bound the navigation by `timeout` and retry a stuck one at once ([cee06ce](https://github.com/doc-detective/doc-detective/commit/cee06ceaa6a38d29dfba0adeaa1f2305b3e2e242))
* **goTo:** match a cleanup step's browser session the way the browser path does ([48ea92c](https://github.com/doc-detective/doc-detective/commit/48ea92ca8c9fd0a89d6b110064067152695cb112))
* **goTo:** resolve a cleanup step's target session before skipping it ([f70492e](https://github.com/doc-detective/doc-detective/commit/f70492e9cebb1d87427daa36e7a4012ba93b62ab))
* **goTo:** skip browser cleanup steps on a stuck navigation ([f95024e](https://github.com/doc-detective/doc-detective/commit/f95024e947caf7280d61b46db4406427c78dfb22))
* **goTo:** skip only cleanup that drives the stuck browser ([87e46c1](https://github.com/doc-detective/doc-detective/commit/87e46c103d9dd4658d0c14737c3cbc223fcf09df))
* **goTo:** stop the test on a stuck navigation whatever the routing ([6811212](https://github.com/doc-detective/doc-detective/commit/681121236ef8ec2f1fb9caebe7a5765527fcec9a))
* **screenshot:** compare URL references from the fetched bytes ([004b99d](https://github.com/doc-detective/doc-detective/commit/004b99d5551a7a69a8b9adb206ac4bd29eebabed))

## [5.9.0](https://github.com/doc-detective/doc-detective/compare/v5.8.0...v5.9.0) (2026-11-29)

### Features

* **compare:** compare each run with the previous one ([fd7410a](https://github.com/doc-detective/doc-detective/commit/fd7410a32dbe3e810d5cde23f538e8764e6afcc1))
* **compare:** fail only on new failures with failOn ([045c62d](https://github.com/doc-detective/doc-detective/commit/045c62d4aefda7f485e728c5c678c618d0c7afb5))
* **httpRequest:** check responses against an inline JSON Schema ([9b3bbb2](https://github.com/doc-detective/doc-detective/commit/9b3bbb2388a171af9206d1a43f4f7142415bcddf))
* **reporters:** tag failures as new, already failing or fixed ([145445c](https://github.com/doc-detective/doc-detective/commit/145445c8a5174e90a55a7d2587724e7ca87e20af))

### Bug Fixes

* **compare:** describe exit codes under failOn new ([213525a](https://github.com/doc-detective/doc-detective/commit/213525acebe6d2522aec95dbb181cc942977c10a))
* **compare:** load nothing when compareTo is false ([dbefafd](https://github.com/doc-detective/doc-detective/commit/dbefafd4035474a0299c9b1010e2e60cbc7b7a7f))
* **hints:** match only generated test IDs, and freeze FAILURE_TAGS ([f1af85f](https://github.com/doc-detective/doc-detective/commit/f1af85f42b156cb7b6d4d1114f47b478d9c187a8))
* **httpRequest:** check response schemas without applying defaults, and await async schemas ([756bf70](https://github.com/doc-detective/doc-detective/commit/756bf7086179cb36e5b5aec7553b37feaeba2391))
* **httpRequest:** don't fill schema defaults into the response ([6a490ca](https://github.com/doc-detective/doc-detective/commit/6a490ca808e15e66b5f838c77f15cdc4ce6e7537))
* **httpRequest:** enforce formats in the OpenAPI request-body check too ([1dc4c91](https://github.com/doc-detective/doc-detective/commit/1dc4c91a31afb678d19a0c02f40885781329fde9))
* **httpRequest:** fail cleanly when a response schema is invalid ([095ed35](https://github.com/doc-detective/doc-detective/commit/095ed357111148d6e06866a25592c5f6bea481ba))
* **httpRequest:** keep the compile error when ajv.errors is empty ([2039101](https://github.com/doc-detective/doc-detective/commit/2039101fe96a948056f1110123299f1f05ebe1db))
* **httpRequest:** treat a resolved async schema check as valid for falsy bodies ([1745596](https://github.com/doc-detective/doc-detective/commit/174559666121e7dab3833e49fb8a5da19b270075))
* **openapi:** keep falsy generated example values ([500abdf](https://github.com/doc-detective/doc-detective/commit/500abdf02cc3272226ed4419c8b30c85eaa71d96))
* **openapi:** use schema defaults in generated examples ([59e5ad6](https://github.com/doc-detective/doc-detective/commit/59e5ad60a8fab59a52fc4c620e50596047f24817))

## [5.8.0](https://github.com/doc-detective/doc-detective/compare/v5.7.0...v5.8.0) (2026-11-28)

### Features

* add a checkFile step that checks files and browser downloads ([43c6b0c](https://github.com/doc-detective/doc-detective/commit/43c6b0c74d1507b7f2db23de0320ca2e1c4541c6))
* **cli:** add --overwrite-screenshots and overwriteScreenshots config ([a959e08](https://github.com/doc-detective/doc-detective/commit/a959e084b2a96ffb5926efb79433bac856a81c2f))
* **detect:** built-in gherkin file type ([a336b7a](https://github.com/doc-detective/doc-detective/commit/a336b7a60878daf66cc5adc17e4083fd3123e371))
* **mockRequest:** answer in sequence and replay HAR files ([6278ba3](https://github.com/doc-detective/doc-detective/commit/6278ba3833a7907a23e5333c4905d3148afcd3c0))
* **reporters:** add a Cucumber JSON reporter ([fb34303](https://github.com/doc-detective/doc-detective/commit/fb343036dab96097b459dce55a56f50798e5bc93))
* **runOn:** load `matrix` values from a JSON file or a sitemap ([5b70039](https://github.com/doc-detective/doc-detective/commit/5b70039906bb48045518b696eb1975d419f45b53))
* **runOn:** run a test once per value with `matrix` ([5d46010](https://github.com/doc-detective/doc-detective/commit/5d46010b36b76f805f39cc20faa234ae1c9087dc))
* **screenshot:** add `mask` to ignore changing areas when comparing ([74540e6](https://github.com/doc-detective/doc-detective/commit/74540e6d1ee1e1c6cc5658b3724c04ca7860db0d))
* **screenshot:** add fullPage and animations to screenshot steps ([a509a3d](https://github.com/doc-detective/doc-detective/commit/a509a3ddce5976dab0c4ea9fce85fe072a04f0cb))
* **screenshot:** add stable capture, capture-only style, and a fonts wait ([2d6753b](https://github.com/doc-detective/doc-detective/commit/2d6753b7a3e423003ab9af488a3307f1d15f0ddf))
* **screenshot:** add threshold, maxDiffPixels, and diff images ([d91c18c](https://github.com/doc-detective/doc-detective/commit/d91c18c2cd0f81dc3c76225b8edaca1bc7ae93ed))

### Bug Fixes

* **app-surface:** treat `{ index }` app window selectors like a bare index ([52966ec](https://github.com/doc-detective/doc-detective/commit/52966ecf2a5c8bcdde8a143aee1e74d7186c1449))
* **checkFile:** fail on an unreadable file and keep `$VAR` shorthands ([27b753e](https://github.com/doc-detective/doc-detective/commit/27b753ea72d3436c01ae684ef2afc8c5d32e55e8))
* **common:** accept a markup `actions` string as a single action ([123aae1](https://github.com/doc-detective/doc-detective/commit/123aae14d584ca4e3d3c8b6a4c3092fc5d8e3296))
* **config:** accept a string `extensions` on a fileType ([82deb99](https://github.com/doc-detective/doc-detective/commit/82deb9977cd9d489f294070c9b8a6d9aa87b82ad))
* **detect:** dedent multi-line statement bodies before parsing ([1ac642a](https://github.com/doc-detective/doc-detective/commit/1ac642a2b531a6789b4fb40e1df72eac6732a8da))
* **detect:** keep statement text out of the unparsed-statement warning ([67dee1c](https://github.com/doc-detective/doc-detective/commit/67dee1caaa79eabbf5a00a52117f790db69b90cc))
* **detect:** keep the gherkin step regex linear ([fbe2f7e](https://github.com/doc-detective/doc-detective/commit/fbe2f7e69a0da16fa9333714ad5e74a0126300cc))
* **detect:** report inline statements that don't parse ([4fe181d](https://github.com/doc-detective/doc-detective/commit/4fe181d68499c95e219f3f94462eb5bd9aab568b))
* **detect:** run before and after files for inline test statements ([03b5f8f](https://github.com/doc-detective/doc-detective/commit/03b5f8fa187b40d8aa5c3d1834b663dc47abc84d))
* **detect:** substitute a runShell fileType's `$1` with forward slashes on Windows ([20e4ef0](https://github.com/doc-detective/doc-detective/commit/20e4ef0b455dc80e88d7472328dfaab920dcc2aa))
* **detect:** substitute a runShell fileType's `$1` without JSON escaping ([ecab7b8](https://github.com/doc-detective/doc-detective/commit/ecab7b85fb6c0cc158913d5d31f1094a6ac214be))
* **dita:** type into a uicontrol by its accessible name ([c460c98](https://github.com/doc-detective/doc-detective/commit/c460c988f3a9847d698fad78944b9ec0f0126c97))
* **docs:** fill array examples up to minItems in schema references ([c1ea010](https://github.com/doc-detective/doc-detective/commit/c1ea010b427e83dc9687ca477d6300accbc44522))
* **find:** treat a string elementClass as one class for every target ([40c4682](https://github.com/doc-detective/doc-detective/commit/40c4682e693d025a3f6c3bcb9abbbc6ec40aa0d8))
* **gherkin:** don't fold an ignored response status into the request ([db9cc3a](https://github.com/doc-detective/doc-detective/commit/db9cc3af439b79c8897732cf1f47ac60c59b673e))
* **gherkin:** skip ignored emulation steps and keep quotes in fill-in selectors ([91ad990](https://github.com/doc-detective/doc-detective/commit/91ad990c1148878d7efd8b8467471332c6776d51))
* **gherkin:** warn about a fill-in value with double quotes instead of mistyping it ([e208f97](https://github.com/doc-detective/doc-detective/commit/e208f977bcf004dadb1d1d005bab6625ecac2810))
* **goTo:** require a full key after a leading `$$matrix.` in URLs ([53c5f04](https://github.com/doc-detective/doc-detective/commit/53c5f047bd6c6df0621250a58f372c896a817d8c))
* **mockRequest:** escape brackets in a recorded HAR URL's pattern ([cc19cb9](https://github.com/doc-detective/doc-detective/commit/cc19cb99c4a87d15501c11c965a5e75dd9f89e3c))
* **mockRequest:** fail on a malformed url pattern with harPath ([42702f5](https://github.com/doc-detective/doc-detective/commit/42702f51a7103a7bf7198ef98130db657c0eb582))
* **mockRequest:** fail on unparsable HAR URLs and keep sequence bodies ([40ee5b3](https://github.com/doc-detective/doc-detective/commit/40ee5b334620a9cce4b39e03142d2c9f4e585d72))
* **mockRequest:** keep response headers on requests a glob mock passes through ([9f0c234](https://github.com/doc-detective/doc-detective/commit/9f0c234d968882754aa7e93b8da451e5a3afe1b2))
* **mockRequest:** name the method filter when no HAR entry matches ([8fd6249](https://github.com/doc-detective/doc-detective/commit/8fd62495351dc37ac83f73aa6291df8b29701735))
* **process:** pass quoted args to cmd.exe intact under background.tty ([ba93459](https://github.com/doc-detective/doc-detective/commit/ba934598cf3fe3a723f9380f24c81d97f8dd70be))
* **recording:** skip autoRecord in contexts with no session to record ([7d342f9](https://github.com/doc-detective/doc-detective/commit/7d342f9c8593c5e9453c91763aec2cd1629690cd))
* **recording:** skip the sessionless autoRecord before spawning ffmpeg ([f265c99](https://github.com/doc-detective/doc-detective/commit/f265c99ede61b31b8e13b0f2af4543bc2c19426b))
* **recording:** warn when the window can't fit Chrome's sharing bar ([478da09](https://github.com/doc-detective/doc-detective/commit/478da0915c8fda9d321cea26256fe7b73c8de491))
* **record:** keep the viewport's size under Chrome's sharing bar ([a52fee4](https://github.com/doc-detective/doc-detective/commit/a52fee4fd7116efdd43939642c8180ebbb878f65))
* **reporters:** base64-encode the recording path embedding ([521b658](https://github.com/doc-detective/doc-detective/commit/521b658add9b7bbf3aa7c773ce0afbbce969af79))
* **reporters:** keep error_message to failed steps in the cucumber report ([603634a](https://github.com/doc-detective/doc-detective/commit/603634a7d6bc1176889d23c3ff3e851f6731e42e))
* **reporters:** put a failed recording on the failed context step ([0d8e6a0](https://github.com/doc-detective/doc-detective/commit/0d8e6a027f37dff4b8a860a6d9d0c1e83d89939a))
* **reporters:** report context failures, read only PNG screenshots, fix the cucumber output path ([34e7622](https://github.com/doc-detective/doc-detective/commit/34e76228122f31209075b10f8ba996e6f95dc447))
* **retries:** read goTo targets before masking in the retry probe ([1c230ed](https://github.com/doc-detective/doc-detective/commit/1c230ed765a74345fa6d3f60ceab38eaa0ec94f0))
* **retries:** retry a Chrome context whose goTo never left about:blank ([83f7e5b](https://github.com/doc-detective/doc-detective/commit/83f7e5bb9a7f127fef4107fc4337dfb27948db35))
* **runCode:** join a relative path onto directory for unresolved steps ([b2b4ecc](https://github.com/doc-detective/doc-detective/commit/b2b4ecc488667f27a5b092e3c1086a59723e9f2e))
* **runCode:** save output to the resolved path when directory is set ([373c5e1](https://github.com/doc-detective/doc-detective/commit/373c5e14f8824e60a0a06743e3ea3094c062bf0a))
* **runOn:** keep the after-step marker on matrix steps ([8542c0b](https://github.com/doc-detective/doc-detective/commit/8542c0b2d566ee3be628caeefe2ab1d2dbcad006))
* **runOn:** leave surrogate character references in a sitemap as written ([7d66b54](https://github.com/doc-detective/doc-detective/commit/7d66b543a84043285b886cd9c242ee47a71cfba4))
* **runOn:** name an empty matrix file, and resolve it against its own folder ([c84359c](https://github.com/doc-detective/doc-detective/commit/c84359c3233ff5d8cfac5b2f6632d38b88314dd7))
* **runOn:** split a long ADR sentence and reuse the whole-reference regex ([0c196e0](https://github.com/doc-detective/doc-detective/commit/0c196e04b56e74490856252601711d24c493c771))
* **screenshot:** always remove capture-only style ([b80c418](https://github.com/doc-detective/doc-detective/commit/b80c4182976f32aeacfbd49a04b018ffce87b511))
* **screenshot:** archive the reference bytes that were compared ([3b8b557](https://github.com/doc-detective/doc-detective/commit/3b8b557114f04c6a49b5b36645047df076a019fd))
* **screenshot:** fit fullPage to both axes and keep the page frozen for geometry ([62a37bb](https://github.com/doc-detective/doc-detective/commit/62a37bbf1254aae0160667b165cd77b9b164fd06))
* **screenshot:** keep crop and fullPage apart in the reference examples ([38718d8](https://github.com/doc-detective/doc-detective/commit/38718d8bc598b34e4f09b174db7e1d37bcfec2da))
* **screenshot:** keep diff artifacts from repeated steps ([805d94f](https://github.com/doc-detective/doc-detective/commit/805d94fd8dc9e4e679e5e0a1d78a40cc4c590a17))
* **screenshot:** keep each frame's scroll for whole-page live blurs ([11a11e9](https://github.com/doc-detective/doc-detective/commit/11a11e90924e053294ea8e1a6c153c1ae45a07fd))
* **screenshot:** keep paused animations paused and recheck fit per capture ([e315273](https://github.com/doc-detective/doc-detective/commit/e3152738b3ca5cde309ae7db28cd64a9504880c4))
* **screenshot:** keep recording checkpoints out of overwriteScreenshots ([7567990](https://github.com/doc-detective/doc-detective/commit/7567990e636d9d2d86d3a6a5f3b576449d5c6297))
* **screenshot:** keep the capture style until geometry is read ([7fe07fa](https://github.com/doc-detective/doc-detective/commit/7fe07fae73cbe29ebedd5205cf1d1c1454950e52))
* **screenshot:** name the real cause when a page won't fit ([3c085c2](https://github.com/doc-detective/doc-detective/commit/3c085c23ac593795092b7f461a6c762d382c1784))
* **screenshot:** read annotation geometry before restoring the window ([caf8d46](https://github.com/doc-detective/doc-detective/commit/caf8d46aa9cf71f4448fcf61f870222f213e866c))
* **screenshot:** recheck size after freezing even when the page first fits ([13a8743](https://github.com/doc-detective/doc-detective/commit/13a874325278328c6e3b6c4cb76db382d5a6bcae))
* **screenshot:** recheck the page size after freezing animations ([c5d3bed](https://github.com/doc-detective/doc-detective/commit/c5d3bed3c52c73ab6d6fc2d05c04c2372e8a198c))
* **screenshot:** restore the scroll after a native full-page capture ([6f01033](https://github.com/doc-detective/doc-detective/commit/6f01033eb727d7eafe87bfe0e8a3efa8a9f1dd2e))
* **screenshot:** skip only on a proven screen cap; read scroll with rects ([6285c38](https://github.com/doc-detective/doc-detective/commit/6285c3864abbee5f6917d1d87858a3ce75c3b1e0))
* **screenshot:** skip Safari full-page captures that can't fit the screen ([4722d8e](https://github.com/doc-detective/doc-detective/commit/4722d8e020b594630f5e799b3dd67c02dd23953d))
* **screenshot:** unique diff artifact names and a run-folder fallback ([5836b6d](https://github.com/doc-detective/doc-detective/commit/5836b6dc301a932e7329be47cbb8d83ecae13269))
* **surface:** file page-opened tabs under the opener's window ([60907b9](https://github.com/doc-detective/doc-detective/commit/60907b912ef1de7a248b562a4f0f4d092aec155c))

## [5.7.0](https://github.com/doc-detective/doc-detective/compare/v5.6.3...v5.7.0) (2026-11-26)

### Features

* add a mockRequest step that answers browser requests ([c4fd8ec](https://github.com/doc-detective/doc-detective/commit/c4fd8ec6991d3ba159da9a18e3ad90a9410063ab))
* add saveState and loadState actions for reusing a sign-in ([1f46609](https://github.com/doc-detective/doc-detective/commit/1f46609298d88fe03169f1fccae8b07e6b27fef0))
* add totp() expression for one-time codes ([df1ff46](https://github.com/doc-detective/doc-detective/commit/df1ff46b14d8368d818e26d5e8c64e5bdd320e7e))
* **bidi:** enable the BiDi socket for every Chrome session ([a845930](https://github.com/doc-detective/doc-detective/commit/a845930dcdc8766f52f6b5e3cc1fd0a0eab4747e))
* **bidi:** run Chrome element commands over BiDi ([5fbd192](https://github.com/doc-detective/doc-detective/commit/5fbd1924ec63d2d7cbeebed9214fd14594c01365))
* **contexts:** emulate color scheme, locale, timezone, pixel density, motion and clock ([db1904a](https://github.com/doc-detective/doc-detective/commit/db1904a7c658422477e6df8fb72df48b47f17861))

### Bug Fixes

* **bidi:** correct the BIDI_BROWSERS comment and test mixed-case names ([ce6f7bd](https://github.com/doc-detective/doc-detective/commit/ce6f7bd0c8447cb2a9a4e00fe50a2c02cf0a3368))
* **bidi:** keep driver state out of webdriverio's BiDi clone ([8661904](https://github.com/doc-detective/doc-detective/commit/8661904fe1c09fe11084da1a83802144a3966cd1))
* **cookie:** publish cookie files atomically with owner-only permissions ([62ee260](https://github.com/doc-detective/doc-detective/commit/62ee2603f7a78bff1efde651560c62a6f32c19e9))
* **cookies:** keep httpOnly and sameSite in cookie files, restyle messages ([8eba591](https://github.com/doc-detective/doc-detective/commit/8eba591a5a7afca4c6449842fac5d9c33f505b0f))
* **emulation:** drop opposing motion flags and merge blink settings under driverOptions ([9fd356a](https://github.com/doc-detective/doc-detective/commit/9fd356a7cc6b4174ac0e9b59efc9c60d04e98754))
* **emulation:** fail an unparseable clock and build the open error from one helper ([269fdf3](https://github.com/doc-detective/doc-detective/commit/269fdf3e486758acb48461fe6a591ae9505596ff))
* **emulation:** keep emulation through driverOptions, Date subclasses and the open page ([6c65230](https://github.com/doc-detective/doc-detective/commit/6c6523062fccac28b4f53697436313422bf82610))
* **emulation:** skip timezone in Firefox on every platform ([b63623a](https://github.com/doc-detective/doc-detective/commit/b63623a501befdaed58dd9ff152aae35ce6951a0))
* **expressions:** keep function names whole and reject partial base32 groups ([d1f5dcf](https://github.com/doc-detective/doc-detective/commit/d1f5dcfb2f032cba090c03013cf3d2fc9203dabf))
* **mock:** check for BiDi before reading bodyPath ([c5e808b](https://github.com/doc-detective/doc-detective/commit/c5e808b7765bbd55cb64a58262b7cc7c5e114a76))
* **mock:** name the cause when the browser refuses an intercept ([5b688ba](https://github.com/doc-detective/doc-detective/commit/5b688bab12ad5ed14a865a5c7eba1be7ecc6243c))
* **state:** harden saveState and loadState, and keep cookie files curl-readable ([89b6d3f](https://github.com/doc-detective/doc-detective/commit/89b6d3f4f4e5510541a781c7d35f8944bc34793c))
* **state:** own temp files only after opening them ([4aa52d5](https://github.com/doc-detective/doc-detective/commit/4aa52d554debbf7d8ba0857a5cb13697d633a9bf))
* **state:** publish state files atomically and guard cookie restore ([b07cac1](https://github.com/doc-detective/doc-detective/commit/b07cac1231ad7628a6b12ae3b81d4c9561619b89))

## [5.6.3](https://github.com/doc-detective/doc-detective/compare/v5.6.2...v5.6.3) (2026-11-20)

### Bug Fixes

* **ios:** hard-code the xcodebuild command at the spawn site ([0b3812d](https://github.com/doc-detective/doc-detective/commit/0b3812de1223fad5a85739f3e413e8e07555ed23))
* **ios:** open no iOS session once an interrupt has stopped the builds ([3e491d3](https://github.com/doc-detective/doc-detective/commit/3e491d39a6577fc8a8bd66ad41778ba371382435))
* **ios:** open no session after an interrupted WebDriverAgent build ([08d510e](https://github.com/doc-detective/doc-detective/commit/08d510e37d1ad8d23b790638e4963f706a3ed599))
* **ios:** report a stopped build even when the lock release throws ([acb8940](https://github.com/doc-detective/doc-detective/commit/acb89407377b87143668135523338c3be02dbdbb))
* **ios:** start no WebDriverAgent build after an interrupt ([c222cb8](https://github.com/doc-detective/doc-detective/commit/c222cb80e8dff1f2a1e5697777dbaa9ee7577ecc))
* **ios:** stop xcodebuild when a WebDriverAgent build is interrupted ([8b9cafa](https://github.com/doc-detective/doc-detective/commit/8b9cafaea7fe0362ae9d5152e18507efaeb3c505)), closes [#1005](https://github.com/doc-detective/doc-detective/issues/1005)

## [5.6.2](https://github.com/doc-detective/doc-detective/compare/v5.6.1...v5.6.2) (2026-11-20)

### Bug Fixes

* **recording:** keep the restored cursor inside the viewport ([2a54478](https://github.com/doc-detective/doc-detective/commit/2a54478e920d1d9fd24b4adc761eebff2196eeb0))

## [5.6.1](https://github.com/doc-detective/doc-detective/compare/v5.6.0...v5.6.1) (2026-11-20)

### Bug Fixes

* **android:** install a missing emulator package on first use ([23fe202](https://github.com/doc-detective/doc-detective/commit/23fe2026d491abc9476acba6083c823476ca44d4)), closes [#1006](https://github.com/doc-detective/doc-detective/issues/1006)
* **android:** repair a missing emulator with SDK tools only ([6f50752](https://github.com/doc-detective/doc-detective/commit/6f50752dba4b646cc700b3e7b41e0dc44778c6ee))
* **ios:** stop promising a 10-minute WebDriverAgent build ([c89fd73](https://github.com/doc-detective/doc-detective/commit/c89fd73d64e6978bc68b350f8595120b1bea9eba)), closes [#1008](https://github.com/doc-detective/doc-detective/issues/1008)
* **recording:** keep the live recording handle off the step result ([75fd9b2](https://github.com/doc-detective/doc-detective/commit/75fd9b24208cda85e936cbcf2d128caefb305332)), closes [#1007](https://github.com/doc-detective/doc-detective/issues/1007)

# [5.6.0](https://github.com/doc-detective/doc-detective/compare/v5.5.0...v5.6.0) (2026-11-19)


### Bug Fixes

* **ios:** harden the first-use WebDriverAgent build ([d5d312c](https://github.com/doc-detective/doc-detective/commit/d5d312c6b3de123b7f45b28979744490aec313e9))
* **ios:** report a record failure only from the record update ([ca9e4a9](https://github.com/doc-detective/doc-detective/commit/ca9e4a999e7b503d7ab2815cd06de15d95314cd1))
* keep preflight warnings when a context retries ([27d0bfd](https://github.com/doc-detective/doc-detective/commit/27d0bfdcd7142d3acf85acaa07b27a380855302a))


### Features

* **ios:** build WebDriverAgent on first use ([6a3b266](https://github.com/doc-detective/doc-detective/commit/6a3b266215d175a1a9f7f649c678e90c2a27ddb5))

# [5.5.0](https://github.com/doc-detective/doc-detective/compare/v5.4.0...v5.5.0) (2026-11-18)


### Bug Fixes

* **detect:** address include review findings ([8736261](https://github.com/doc-detective/doc-detective/commit/8736261d440bb0edd45c7df4cc35560c0f48fbcb))
* **detect:** close fences only on spaces and tabs ([4b42ef9](https://github.com/doc-detective/doc-detective/commit/4b42ef948ceba66a80bc6f4bc9f22ced2aa35eb8))
* **detect:** keep lifecycle files in their phase and skip components in code ([d11085f](https://github.com/doc-detective/doc-detective/commit/d11085f93b5a38382e74959e818731f9db88e7a3))
* **detect:** keep MDX comment offsets exact and guard partial realpath ([f5ab422](https://github.com/doc-detective/doc-detective/commit/f5ab422077517d8df74dc314bb6d5c0955879449))
* **detect:** read AsciiDoc lines=N.. as running to the last line ([fe9ed79](https://github.com/doc-detective/doc-detective/commit/fe9ed796116d6c5a824679f03b0f8cd6d7bb4f77))
* **detect:** read MDX imports from the whole included file ([d09c5ad](https://github.com/doc-detective/doc-detective/commit/d09c5ad3fc502e4fb80c6a7ff13a8b46cb1309f5))
* **detect:** skip rST includes in code, literal blocks, and comments ([a984b82](https://github.com/doc-detective/doc-detective/commit/a984b82d754e0730824545063172d34cc2efc385))
* **detect:** warn on an empty rST line option ([d5c3925](https://github.com/doc-detective/doc-detective/commit/d5c39259ffaf7bdaddde9dd2d8d0b0a63dc54f34))
* **detect:** warn on an rST line option that isn't a whole number ([3279799](https://github.com/doc-detective/doc-detective/commit/327979963c803216caf6652baf2fdfd00efb56f7))
* **detect:** warn when an include's line range selects nothing ([df29cf1](https://github.com/doc-detective/doc-detective/commit/df29cf1f5c635964870d3e293267631129c6c383))


### Features

* **detect:** resolve includes during detection ([6f53ca9](https://github.com/doc-detective/doc-detective/commit/6f53ca9260e4b83bdc9aaa96bbe4c327a3013778))


### Performance Improvements

* **detect:** resolve an includer's realpath only after the set lookup ([92ab6ca](https://github.com/doc-detective/doc-detective/commit/92ab6ca2a9d370b3534429853b66018402b31b62))

# [5.4.0](https://github.com/doc-detective/doc-detective/compare/v5.3.1...v5.4.0) (2026-11-17)


### Bug Fixes

* **common:** close wrapped rst inline literals only at valid closers ([38cd627](https://github.com/doc-detective/doc-detective/commit/38cd627bbcb8fbcdf47a21288bd57bc4e5173b1a))
* **common:** keep the rst scanner's regexes linear on long whitespace ([c939c5a](https://github.com/doc-detective/doc-detective/commit/c939c5afbba85892100f0aedcd5168b0b3dbf778))
* **common:** read escapes, quoted literals, and wrapped inline literals in rst ([634e6e1](https://github.com/doc-detective/doc-detective/commit/634e6e12dbd7737da08346f7d278b4c979f3ce28))
* split long ADR sentences and drop an unused variable ([0c5a92f](https://github.com/doc-detective/doc-detective/commit/0c5a92fde4b14f4f3276362e0c4808f18cf54685))


### Features

* add a built-in reStructuredText (rst) file type ([bdb2159](https://github.com/doc-detective/doc-detective/commit/bdb21598aa6de8f5c95192d375c8aad8657a06b7))

## [5.3.1](https://github.com/doc-detective/doc-detective/compare/v5.3.0...v5.3.1) (2026-11-16)


### Bug Fixes

* **container:** pin the image's pre-installed browsers ([ab76c6e](https://github.com/doc-detective/doc-detective/commit/ab76c6e60cf298d4cb7588b29b58204cb9327a3a))
* **runtime:** install the iOS driver best-effort ([077a332](https://github.com/doc-detective/doc-detective/commit/077a332bc1d5ab574e859ada7758127352a91c9a))

# [5.3.0](https://github.com/doc-detective/doc-detective/compare/v5.2.1...v5.3.0) (2026-11-16)


### Bug Fixes

* **runtime:** harden browser refresh against races and failed updates ([15b9682](https://github.com/doc-detective/doc-detective/commit/15b968220a6f55826649fe2e9e95c0dba0e0a381))
* **runtime:** hold off the retry after a failed browser update ([59e9523](https://github.com/doc-detective/doc-detective/commit/59e9523d9f64a5215b6d028ba298478d5470b769))
* **runtime:** report outdated only when a newer build is known ([6a8c85a](https://github.com/doc-detective/doc-detective/commit/6a8c85a9bf7c1b4aaa920f60b764314a96a9be7d))
* **runtime:** throttle a failed check of an outdated browser ([83c340c](https://github.com/doc-detective/doc-detective/commit/83c340cd22b23d3628aa9dd220c321cd2bf0941d))


### Features

* **runtime:** replace outdated cached browsers and drivers ([63398fa](https://github.com/doc-detective/doc-detective/commit/63398fa495107dd0ea4c5bed88a2476a441e9462))

## [5.2.1](https://github.com/doc-detective/doc-detective/compare/v5.2.0...v5.2.1) (2026-11-16)


### Bug Fixes

* **deps:** move to Appium 4 ([a23c386](https://github.com/doc-detective/doc-detective/commit/a23c3860c345ecefb82520b4fb851d25c8b65997))
* **deps:** update dependencies and narrow the Node range ([dd0017b](https://github.com/doc-detective/doc-detective/commit/dd0017bf6812a350e35e1c4e1da5d7a6c2ab5923))
* state both supported Node ranges in the docs and the upgrade hint ([4e446e0](https://github.com/doc-detective/doc-detective/commit/4e446e03db6d41ce73ba67e93c5607349329d63a))

# [5.2.0](https://github.com/doc-detective/doc-detective/compare/v5.1.0...v5.2.0) (2026-11-15)


### Bug Fixes

* **validate:** mask output and run the fixture's checks in order ([444e8d2](https://github.com/doc-detective/doc-detective/commit/444e8d208b1a5d02cec70bb86819cdd7a1eb19c1))


### Features

* **cli:** add validate subcommand ([77e4cf6](https://github.com/doc-detective/doc-detective/commit/77e4cf6a7f84bba3873a0a76e32c86940c059139))

# [5.1.0](https://github.com/doc-detective/doc-detective/compare/v5.0.0...v5.1.0) (2026-11-15)


### Bug Fixes

* **annotate:** keep an image target's place through an update ([f1e254a](https://github.com/doc-detective/doc-detective/commit/f1e254ae3812356fc43ed0f15e095bec395abcda))
* **annotate:** track only the elements this render tagged ([c3645e6](https://github.com/doc-detective/doc-detective/commit/c3645e6c747facc9f925cbd17db971a9cf2a0911))
* **find:** drop two schema edits that made the PR diff too large ([19e7701](https://github.com/doc-detective/doc-detective/commit/19e7701561bd69ac9081919a5c647ae7238e3c71))
* **find:** fail `elementImage` on an app surface beside a native selector ([48f8821](https://github.com/doc-detective/doc-detective/commit/48f8821cf799f9d2317de8e8606f2ec94e720523))
* **find:** fail only the step when matching errors, and retry a failed load ([d2a90fa](https://github.com/doc-detective/doc-detective/commit/d2a90fae51b1b3ab7b9a1a83d25805163d4dea2f))
* **find:** free a size's reference and mask when an allocation fails ([7556f4a](https://github.com/doc-detective/doc-detective/commit/7556f4aff617739effc5d7a257f773dc41bb3680))
* **find:** free the gray surface when the color one can't be made ([ed5d22e](https://github.com/doc-detective/doc-detective/commit/ed5d22eafb3056583ac219193a26c5f49d72aeb0))
* **find:** install sharp as a core package when a step uses elementImage ([ee237e0](https://github.com/doc-detective/doc-detective/commit/ee237e0b41060139626eb9f50b2c2022414d59b0))
* **find:** keep a reason's own question or exclamation mark ([03fba61](https://github.com/doc-detective/doc-detective/commit/03fba6153b03396d122f871826260047b32cb826))
* **find:** keep an out-of-scope neighbor from hiding a match ([036f457](https://github.com/doc-detective/doc-detective/commit/036f457caf8f2f4d2bec7385e5cfc0d4c356e6b3))
* **find:** keep one-time listeners one-time when restoring them ([07cb0d0](https://github.com/doc-detective/doc-detective/commit/07cb0d0c5d26f50435a5c0ac31b58789c76f4e7e))
* **find:** keep the other regions when one element goes stale ([052ca5a](https://github.com/doc-detective/doc-detective/commit/052ca5ab3579f177dbb037c8813bc598083693ce))
* **find:** leave elements with no size out of an image search's scope ([705f383](https://github.com/doc-detective/doc-detective/commit/705f3831473140df71cc7f4b3f4f991dab9493d2))
* **find:** make elementImage do what its page promises ([208a40c](https://github.com/doc-detective/doc-detective/commit/208a40c8de44928c40802ec2da6ac3afd731426f))
* **find:** name the `threshold` an author wrote when an image misses ([c545f8a](https://github.com/doc-detective/doc-detective/commit/c545f8a211f932531dc2f16120ef254d81f65754))
* **find:** print a score below 0 as 0 in a failed step ([2925322](https://github.com/doc-detective/doc-detective/commit/2925322660134c333bd99dd8328185fad7a2f8a6))
* **find:** read the other criteria's elements one at a time ([a62d0a9](https://github.com/doc-detective/doc-detective/commit/a62d0a9e18b652684b71cb1e47c72695d9f91b5d))
* **find:** retry a look when the page replaces an element mid-look ([9c72cd5](https://github.com/doc-detective/doc-detective/commit/9c72cd58eaf6c3d73952b75d0d1b375f3ab5bcc6))
* **find:** scope to the boxes an element and its overflow cover ([b6a85d8](https://github.com/doc-detective/doc-detective/commit/b6a85d8303f4c3f1f0f9f62d7ac12d3548d8636b))
* **find:** scope to what an element contains, and keep live image targets ([24a3242](https://github.com/doc-detective/doc-detective/commit/24a32427f695226065564abd2c691897a0afbe68))
* **find:** skip a size that resizing blurs into one color ([2952ec5](https://github.com/doc-detective/doc-detective/commit/2952ec5db34919105eba952fd635483b9b32dd5a))
* **find:** stop wrong colors passing at another size, and fix multi-color scores ([51fbe52](https://github.com/doc-detective/doc-detective/commit/51fbe52ee05f3a75c547626c62a9259166985c1a))
* **find:** take turns capturing, so a recording's cursor stays hidden ([b68065d](https://github.com/doc-detective/doc-detective/commit/b68065df35a7cadbdc2068c9436f49c16e17103d))
* **find:** three matching fixes from the third verification round ([00a2354](https://github.com/doc-detective/doc-detective/commit/00a235488a48393e29afde3f4f9753f6024fb1ef))
* **find:** use an example image in the schema that works when copied ([cbb6443](https://github.com/doc-detective/doc-detective/commit/cbb644311d0dba44c80824112fb694d4fea45f53))
* **find:** word image failures like every other failure ([2e17e3e](https://github.com/doc-detective/doc-detective/commit/2e17e3e982921e6a40f47aa0e4f519c33c4893ad))
* **goTo:** name every criterion a waitUntil.find looked for ([4b32a11](https://github.com/doc-detective/doc-detective/commit/4b32a11bfded8fdadbec216ade82bd1752e9fb89))
* **runtime:** fail a load when the install lock never frees ([6d22950](https://github.com/doc-detective/doc-detective/commit/6d22950887fac2855dfcb2664d027d22c04916bf)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **runtime:** give SIGKILL its own grace before releasing the lock ([42c22b9](https://github.com/doc-detective/doc-detective/commit/42c22b94b4da145028f65935599ac11cfbeafa6e)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **runtime:** hold the install lock until a timed-out npm exits ([e2a1ae7](https://github.com/doc-detective/doc-detective/commit/e2a1ae73e2c0b87522b25125e179e35cfaa97e2f)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **runtime:** resolve a relative cache dir to an absolute path ([b751f3a](https://github.com/doc-detective/doc-detective/commit/b751f3a7e9898628d1bd190020da5cd608b25d81)), closes [#897](https://github.com/doc-detective/doc-detective/issues/897)
* **runtime:** serialize installs into one cache through the runtime lock ([a0df91b](https://github.com/doc-detective/doc-detective/commit/a0df91bbef87ad34fcbe3368293c092d37e98a37)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **runtime:** wait for an install in progress before loading a cache hit ([c0304d0](https://github.com/doc-detective/doc-detective/commit/c0304d0f7fd4d51992dc52c92b834e8195969a76)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **runtime:** wait for an install in progress with autoInstall false too ([f493e2a](https://github.com/doc-detective/doc-detective/commit/f493e2a731252dabcc11bff620451465889771be)), closes [#896](https://github.com/doc-detective/doc-detective/issues/896)
* **schema:** reject `elementImage` inside `find.type` ([bab15fe](https://github.com/doc-detective/doc-detective/commit/bab15fe9f8866998553262f1613cedd1f4f94ccd))
* **screenshot:** blur where a tracked blur was during the capture ([e5d7a65](https://github.com/doc-detective/doc-detective/commit/e5d7a65b1a48070d62a65a01f341069938b0ce46))
* **screenshot:** burn live annotate blurs into the capture ([c7ed6c6](https://github.com/doc-detective/doc-detective/commit/c7ed6c677713d5df0f1d6bf12fa5b98f69ff27ea))
* **screenshot:** center crop targets so fixed headers don't cover them ([47c3fcd](https://github.com/doc-detective/doc-detective/commit/47c3fcd4c0becdd7fb0c6138d701c14ac3ccaeab)), closes [#145](https://github.com/doc-detective/doc-detective/issues/145)
* **screenshot:** crop same-scale size mismatches instead of resampling ([39b9d0d](https://github.com/doc-detective/doc-detective/commit/39b9d0d301b5c43cb5ea2ab3512462130dcea026)), closes [#719](https://github.com/doc-detective/doc-detective/issues/719)
* **screenshot:** fail when the page changes between capture and blur read ([66a81c9](https://github.com/doc-detective/doc-detective/commit/66a81c9d15c23e3e2af557bb34e5173c16b2802c))
* **screenshot:** keep the stronger live blur where blurs overlap ([9788976](https://github.com/doc-detective/doc-detective/commit/9788976ae625a491994a023edc09740349692210))
* **screenshot:** note every frame a live blur is drawn in during a capture ([e28a0f2](https://github.com/doc-detective/doc-detective/commit/e28a0f238889bca9c27e490d36607b4d26d1e44f))
* **screenshot:** say plainly which live blurs couldn't be read ([0c2ef93](https://github.com/doc-detective/doc-detective/commit/0c2ef93d8617a6bdb7a933b32de83dc0febcf0ad))
* **security:** bound the inline-attribute regex and hash temp names with SHA-256 ([2fba60c](https://github.com/doc-detective/doc-detective/commit/2fba60c5667d907c342905eff3a65731f5828779)), closes [#948](https://github.com/doc-detective/doc-detective/issues/948)


### Features

* **find:** accept elementImage in schemas and install its matcher on demand ([7f10c52](https://github.com/doc-detective/doc-detective/commit/7f10c52ed861c046e604dac2da819ef3a0151227))
* **find:** find elements by matching an image on screen ([131a535](https://github.com/doc-detective/doc-detective/commit/131a5354f9e16c8c298c8d0dd719e6ee18bf62d5))
* **find:** try a crop at 175%, 225%, 250%, and 300% display scale too ([aa75661](https://github.com/doc-detective/doc-detective/commit/aa75661261d75f0045b56e73a66465c2f218eb76))
* **find:** use elementImage in the actions that build on find ([a27922a](https://github.com/doc-detective/doc-detective/commit/a27922ab25254b4bf06ca2b7c0d49adc1eaa917e))

# [5.0.0](https://github.com/doc-detective/doc-detective/compare/v4.43.0...v5.0.0) (2026-11-13)


* build(node)!: raise the Node floor to 24.15, and test on 26 ([20dc1ec](https://github.com/doc-detective/doc-detective/commit/20dc1ec7fc1c7ed2c3ee70d071f614807d576ce9))
* docs(browser)!: document the narrowed find.click object ([a2dfc63](https://github.com/doc-detective/doc-detective/commit/a2dfc637f4ba376ff5a997ea3dea0ea1e38a7378)), closes [#816](https://github.com/doc-detective/doc-detective/issues/816)
* feat(api)!: reject invalid specs from runTests() by default ([85f1e0c](https://github.com/doc-detective/doc-detective/commit/85f1e0c881fe389a82c00fe27c666779924e1d3e))
* feat(api)!: trim the JS exports, and name reports after the run ID ([81161a2](https://github.com/doc-detective/doc-detective/commit/81161a2a74377c618da1ae651bb9424fb394a0d7)), closes [#340](https://github.com/doc-detective/doc-detective/issues/340)
* feat(browser)!: normalize browser steps in validate() and tighten click ([979fd2b](https://github.com/doc-detective/doc-detective/commit/979fd2b6361f11c6344f1b189a3b1553f49adf59)), closes [#816](https://github.com/doc-detective/doc-detective/issues/816)
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([f2a0dc9](https://github.com/doc-detective/doc-detective/commit/f2a0dc967f3ff695f654fd908d9bbc1ff511b493))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([2df0a78](https://github.com/doc-detective/doc-detective/commit/2df0a785305571b2158c34117d86be232f8ec563))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([6ce099c](https://github.com/doc-detective/doc-detective/commit/6ce099c08560d5266a08a19bc3a212e85ad773d9))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([4c7e409](https://github.com/doc-detective/doc-detective/commit/4c7e4091ed21cd700e31de9ab919e02ed7f6a6e8))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([d1d7c1c](https://github.com/doc-detective/doc-detective/commit/d1d7c1c68cf4a71bc3a57be04e6e43bb833131a6))
* feat(capture)!: normalize capture steps and default their paths under outputDir ([4f69d7e](https://github.com/doc-detective/doc-detective/commit/4f69d7e3f8492d695b9696365af8f2bd8b6fcd62))
* feat(capture)!: take screenshots and recordings by default ([77594b3](https://github.com/doc-detective/doc-detective/commit/77594b31dd4d886da63fb97e847ce7c899be05d0))
* feat(capture)!: take screenshots and recordings by default ([989e252](https://github.com/doc-detective/doc-detective/commit/989e2520142d1cc2fa5a0cf163c4a47719b01e1c))
* feat(capture)!: take screenshots and recordings by default ([d316ef7](https://github.com/doc-detective/doc-detective/commit/d316ef78dfbe257329ed1a7a12927efa7e7f1266))
* feat(capture)!: take screenshots and recordings by default ([58194e3](https://github.com/doc-detective/doc-detective/commit/58194e3c5ef65a79e081c469be2a1263279fa8e7))
* feat(capture)!: take screenshots and recordings by default ([9008fa8](https://github.com/doc-detective/doc-detective/commit/9008fa8fe7196f1c92a380a020951912c8bd27e1))
* feat(capture)!: take screenshots and recordings by default ([994af2e](https://github.com/doc-detective/doc-detective/commit/994af2eb4b0ebdc29a3de9555808228d906e2492))
* feat(capture)!: take screenshots and recordings by default ([467c484](https://github.com/doc-detective/doc-detective/commit/467c484179ba069eaca8adf51802b026c0ba69e8))
* feat(capture)!: take screenshots and recordings by default ([b3bf302](https://github.com/doc-detective/doc-detective/commit/b3bf302a1969da28db86d38bc3350da6d138f700))
* feat(capture)!: take screenshots and recordings by default ([1893311](https://github.com/doc-detective/doc-detective/commit/189331129c9cb416156a7fd96b1013ff8767191e))
* feat(cli)!: add user config, .env loading, and XDG paths ([e9e2082](https://github.com/doc-detective/doc-detective/commit/e9e2082a9ad6b1e405fed17538b750d840f8c633))
* feat(cli)!: compose output modes, or refuse the ones that share stdout ([c08b113](https://github.com/doc-detective/doc-detective/commit/c08b11329e347a34fae1972707b1f2e36c1864f2))
* feat(cli)!: exit 2 when every spec skips ([fe20ec9](https://github.com/doc-detective/doc-detective/commit/fe20ec913b8f282099ca8dcaad816752cb2603ae))
* feat(cli)!: exit on outcomes, and make --output a results file ([ff21590](https://github.com/doc-detective/doc-detective/commit/ff21590db4c270f6fdd24a487b787f55286cc37b))
* feat(cli)!: lay out the v5 commands and deprecate old arguments ([9fa2ac2](https://github.com/doc-detective/doc-detective/commit/9fa2ac2b2e1ed338fbd5ae6b4b57e9047927a4f0))
* feat(cli)!: one error format for config and spec schema errors ([424f00e](https://github.com/doc-detective/doc-detective/commit/424f00ea583b1c3895ee6b4a88b037cedaea861a))
* feat(cli)!: one separator per list flag, and a quieter JS API ([32a3fdc](https://github.com/doc-detective/doc-detective/commit/32a3fdc8a32c45c70923542842c20962440dce09))
* feat(cli)!: rewrite help text and error messages ([176aa9a](https://github.com/doc-detective/doc-detective/commit/176aa9a1a2d655be3980a864b0d88180389203a2))
* feat(cli)!: separate results from logs, and honor color and debug scopes ([91d1474](https://github.com/doc-detective/doc-detective/commit/91d14749c2a6d21b1f7cbcac7a770a64937b7f4f))
* feat(common)!: return the effective step from validate() ([928fe0c](https://github.com/doc-detective/doc-detective/commit/928fe0cee2bf53be17ff4b0a485bada915d6cca5))
* feat(config)!: rename beforeAny to beforeAll ([583144f](https://github.com/doc-detective/doc-detective/commit/583144f3ca850eabd0e7d6d8ed71ed1db4f6bcc8))
* feat(detection)!: detect tests with selectors ([0ce2539](https://github.com/doc-detective/doc-detective/commit/0ce2539299c1ba3d42e554b1a420415fccc40b3a))
* feat(detection)!: move the built-in fileTypes to selectors ([9071338](https://github.com/doc-detective/doc-detective/commit/9071338a561b0e1f1fe11ff3303aea951d5c8d3e))
* feat(http)!: normalize navigation and HTTP steps in validate() ([872167d](https://github.com/doc-detective/doc-detective/commit/872167db4eba0c8a631f46df28ad2b9619be3bd4))
* feat(output)!: mask environment variable values in logs, reports, and results ([8c10dae](https://github.com/doc-detective/doc-detective/commit/8c10daead5c4f7b6757e882feec9e407c1f1056c))
* feat(output)!: mask environment variable values in saved step output ([88d43db](https://github.com/doc-detective/doc-detective/commit/88d43dba8109b6d88e1f3f8c2c5cf95b949e3327))
* feat(output)!: mask environment variable values in saved step output ([21b0222](https://github.com/doc-detective/doc-detective/commit/21b02227e289ee0890bdf8735e1e3bfa3c3b9211))
* feat(output)!: mask environment variable values in saved step output ([692c836](https://github.com/doc-detective/doc-detective/commit/692c836f1c4789b2db7ed8d91a8d6280115633b8))
* feat(output)!: mask environment variable values in saved step output ([099d31c](https://github.com/doc-detective/doc-detective/commit/099d31c66ff169acc0946c327fcd2269b3a4da4a))
* feat(output)!: mask environment variable values in saved step output ([dcc86c1](https://github.com/doc-detective/doc-detective/commit/dcc86c10eeba3bd6919da189277a5966e88cb049))
* feat(outputs)!: name three boolean match outputs as statements ([1583d24](https://github.com/doc-detective/doc-detective/commit/1583d240f68dc1152747d7524883e774fc374df9))
* feat(outputs)!: name three boolean match outputs as statements ([f97db7c](https://github.com/doc-detective/doc-detective/commit/f97db7cf185b3cfeeca2519a35c7c8ee8a89dac4))
* feat(outputs)!: name three boolean match outputs as statements ([8703442](https://github.com/doc-detective/doc-detective/commit/870344217e69381335b2345b4b41d9d21eec8124))
* feat(process)!: normalize process and surface steps in validate() ([260b5d6](https://github.com/doc-detective/doc-detective/commit/260b5d67f44d1174e15ff6a80e63eab2fe6d711e))
* feat(process)!: start every timeout at 1 ([042fced](https://github.com/doc-detective/doc-detective/commit/042fced7d35f36b974968b257b6eca6cde270699))
* feat(record)!: record headless Chrome and use Chrome by default ([eee1a23](https://github.com/doc-detective/doc-detective/commit/eee1a23b784a06076ebc00183cb588ac65b6021c))
* feat(record)!: record headless Chrome and use Chrome by default ([9f0b420](https://github.com/doc-detective/doc-detective/commit/9f0b420f718b6528663e59e8a9be0f3c4266295d))
* feat(report)!: declare the report contract, and fix the --plain browser column ([de6c323](https://github.com/doc-detective/doc-detective/commit/de6c323aeba515049d6af24167d42a983ac24261))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([7fb56bf](https://github.com/doc-detective/doc-detective/commit/7fb56bf507f17244150c648516528c075ede394c))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([03d0a3e](https://github.com/doc-detective/doc-detective/commit/03d0a3ef5dadfab7f5a9b4cc1d3fa58908d8a624))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([33c55c5](https://github.com/doc-detective/doc-detective/commit/33c55c5e2f71fc3629bd26420cca21a2e62b5da1))
* feat(report)!: report the automatic recording on its context ([5bf3083](https://github.com/doc-detective/doc-detective/commit/5bf3083c72edfd329a6774dec8f80edaf8263e7b))
* feat(reporters)!: report the same results in every reporter ([f7ef1f4](https://github.com/doc-detective/doc-detective/commit/f7ef1f43a3d7f40ad483519a2e44e8d475191a44))
* feat(reporters)!: report the same results in every reporter ([46ffa0a](https://github.com/doc-detective/doc-detective/commit/46ffa0a8ee1fab1d323e3933e2dd2846bd3537e1))
* feat(reporters)!: report the same results in every reporter ([ed47784](https://github.com/doc-detective/doc-detective/commit/ed4778422c4c585d1a2031e848895891de32dde9))
* feat(routing)!: reject routing actions the runner can't perform at that scope ([d3e338e](https://github.com/doc-detective/doc-detective/commit/d3e338e668e21b1ad4105c31d687c34e3531167b))
* feat(runCode)!: accept py and js as languages ([6167609](https://github.com/doc-detective/doc-detective/commit/6167609eeb48ebddfb09b222967f46baf8e92d0b))
* feat(schemas)!: reject keys that do nothing ([5a42812](https://github.com/doc-detective/doc-detective/commit/5a42812dba45dae1aea786d95844f50bebdd423d))
* feat(schemas)!: reject keys that do nothing ([b5e88fb](https://github.com/doc-detective/doc-detective/commit/b5e88fb438e2295cdeb8370db8f05bdebf3742ce))
* feat(schemas)!: reject keys that do nothing ([3cebd3d](https://github.com/doc-detective/doc-detective/commit/3cebd3d809b8bdb05a1479e435003735ddc851da))
* feat(schemas)!: reject retry in a step's onSkip, and beforeAll with beforeAny ([edf61f0](https://github.com/doc-detective/doc-detective/commit/edf61f02d2e215aeefc713234d137d9649fdad4f))
* feat(schemas)!: reject unknown keys on specs and steps ([1f33d00](https://github.com/doc-detective/doc-detective/commit/1f33d008f0d783bee44ea04f3286c1b65d2c2c1a))
* feat(schemas)!: require goTo and httpRequest timeouts of at least 1 ms ([6c02507](https://github.com/doc-detective/doc-detective/commit/6c0250758d312906ea4d3dc71152986f266d002f))
* fix(cli)!: an empty reporters list means none, and one --agent list in postinstall ([1fa04fd](https://github.com/doc-detective/doc-detective/commit/1fa04fd0e7a47598a2e56420efb80486fa65005b))
* fix(cli)!: reject global flags that lsp and runner can't honor ([93e5681](https://github.com/doc-detective/doc-detective/commit/93e568139a6cda9dc96b1dfce01aff1ae574875a))
* fix(config)!: one config env var and one precedence order ([5293a74](https://github.com/doc-detective/doc-detective/commit/5293a748f9ad1bab89b8f7ede99de2569aae1749))
* fix(config)!: resolve each relative path against the source that set it ([f72579c](https://github.com/doc-detective/doc-detective/commit/f72579c40d13d8ed09b40145b827acd6689642ea))
* fix(config)!: resolve paths per source, and keep the run's cache in process ([77109ab](https://github.com/doc-detective/doc-detective/commit/77109ab25fdb6bddc696c66f368f93f75b27ebe6))
* fix(core)!: stop checks passing without testing anything ([4d2d800](https://github.com/doc-detective/doc-detective/commit/4d2d8000a86cb30fdcb115aa4ce8f2bd9b4dd661)), closes [#424](https://github.com/doc-detective/doc-detective/issues/424) [#216](https://github.com/doc-detective/doc-detective/issues/216) [#215](https://github.com/doc-detective/doc-detective/issues/215) [#720](https://github.com/doc-detective/doc-detective/issues/720) [#711](https://github.com/doc-detective/doc-detective/issues/711)
* fix(core)!: use common's default fileTypes table in the runner ([c4d6231](https://github.com/doc-detective/doc-detective/commit/c4d6231bd5da57cce922c9b40521a0b9732d1fc4))
* fix(report)!: make every real report validate against report_v3 ([267d7e4](https://github.com/doc-detective/doc-detective/commit/267d7e4e710bf76d8ecbb3d150409e96001d1f60))
* fix(report)!: make every real report validate against report_v3 ([c96b449](https://github.com/doc-detective/doc-detective/commit/c96b449fb95763769743e9de3e82a28ad20b900a))
* fix(report)!: make every real report validate against report_v3 ([a4b3170](https://github.com/doc-detective/doc-detective/commit/a4b3170188e11951ab7860364972e39ca9f96d48))
* fix(schemas)!: accept only cookie strings with a valid object form ([90683d0](https://github.com/doc-detective/doc-detective/commit/90683d062f0687b4b461ce8e2f7b5d9bc9d3bef0))
* fix(schemas)!: reject empty cookie paths and protocol-relative URLs ([6f43846](https://github.com/doc-detective/doc-detective/commit/6f43846832d0969de22d9723c121da81c6fa41bf))
* refactor(cli)!: replace yargs with commander ([ef831c8](https://github.com/doc-detective/doc-detective/commit/ef831c8c01ab0fc57d774f92f321f4e792a7d833))


### Bug Fixes

* **agents:** end the marketplace warning with a period, and split a long ADR sentence ([8533d2f](https://github.com/doc-detective/doc-detective/commit/8533d2f3f8a32a8b6514df97af82a2a89864c753))
* **agents:** honor bestEffort when the marketplace re-add's spawn throws ([0f51d05](https://github.com/doc-detective/doc-detective/commit/0f51d05ec746f154ff49c026415c6730d4a9ceea))
* **agents:** install agent-tools from its feat/v5-rc branch until CLI 5 GA ([368f286](https://github.com/doc-detective/doc-detective/commit/368f2861be17a86079e964dae3c8dfe2992e7327))
* **agents:** pin agent tools to the v2 tag ([adcd2b6](https://github.com/doc-detective/doc-detective/commit/adcd2b6bf7c02f269d058b907d09a5fdb07a0d70)), closes [marketplace#ref](https://github.com/marketplace/issues/ref)
* **agents:** pin agent-tools installs to the v1 tag ([c6878dd](https://github.com/doc-detective/doc-detective/commit/c6878ddc8f36c5d7a81683eccc687d7a43d387a2)), closes [#815](https://github.com/doc-detective/doc-detective/issues/815) [#854](https://github.com/doc-detective/doc-detective/issues/854)
* **agents:** pin Claude Code and Copilot CLI marketplaces to the agent-tools ref ([d42e33b](https://github.com/doc-detective/doc-detective/commit/d42e33b6ff586fec94779ea4bbf577915e0730c2))
* **api:** deep-merge the caller config over pre-resolved tests' config ([9df615f](https://github.com/doc-detective/doc-detective/commit/9df615f0ee7963e87b332063879ed50047020a37))
* **api:** name exitOnFail in the invalid-specs error ([3c34d3e](https://github.com/doc-detective/doc-detective/commit/3c34d3e39a725983471be15f3a708efad01ed582))
* **capture:** count authored steps named like the automatic recording ([c0f7bc9](https://github.com/doc-detective/doc-detective/commit/c0f7bc96ca7ba08d8df6c9b74ab2ac0024c30618))
* **capture:** count authored steps named like the automatic recording ([d899e65](https://github.com/doc-detective/doc-detective/commit/d899e654cebd86e74f18d89d99d81df565722fe0))
* **capture:** count authored steps named like the automatic recording ([d15864b](https://github.com/doc-detective/doc-detective/commit/d15864ba8e803f778df774e886fe60d0a4990645))
* **capture:** count authored steps named like the automatic recording ([12066ef](https://github.com/doc-detective/doc-detective/commit/12066ef5466293b7a6fe9b2684e2d61bce4ac966))
* **capture:** count authored steps named like the automatic recording ([2241423](https://github.com/doc-detective/doc-detective/commit/22414239ffbc2f93e4887b22fca946105aad171e))
* **capture:** count authored steps named like the automatic recording ([3b7335b](https://github.com/doc-detective/doc-detective/commit/3b7335b7f7abe6d7e79cebc2381354e60c985860))
* **capture:** fail a screenshot closed when the page won't run the blur ([5a2f72f](https://github.com/doc-detective/doc-detective/commit/5a2f72fad144b715b6dad42ba8200767cb9d2b4c))
* **capture:** fail a screenshot closed when the page won't run the blur ([f017f12](https://github.com/doc-detective/doc-detective/commit/f017f12f09bd633fe3d2e3951280c067f12ccab4))
* **capture:** fail a screenshot closed when the page won't run the blur ([5b9b7ba](https://github.com/doc-detective/doc-detective/commit/5b9b7bad2ba2a3fe4c12eb78f1569893284cab7a))
* **capture:** fail a screenshot closed when the page won't run the blur ([cec890e](https://github.com/doc-detective/doc-detective/commit/cec890e739c7f5ae76173a0a218be398eccbd043))
* **capture:** keep the authored capture object unchanged in its normalizer ([a3e9798](https://github.com/doc-detective/doc-detective/commit/a3e979866731e592fa96edff683518b1790799bb))
* **capture:** place capture paths in the runner, so reports show them absolute ([1319fb0](https://github.com/doc-detective/doc-detective/commit/1319fb0839c8fb8a8cf86f3fa27f57203c97317f))
* **capture:** wait for a variable in a capture's path or directory ([7b7eff7](https://github.com/doc-detective/doc-detective/commit/7b7eff7fa01430b49e1ee29af8fc57c8fc10f2af))
* **cli:** carry v2 config output into outputDir ([d4f0934](https://github.com/doc-detective/doc-detective/commit/d4f09344f8853531f1196a9c771cf1406822b754))
* **click:** fail a boolean click with a hint to quote it ([83dabd7](https://github.com/doc-detective/doc-detective/commit/83dabd7225319103844e05344a4480915193874a))
* **cli:** cut a long value on its encoded text, and guard unknown fileTypes ([f28c575](https://github.com/doc-detective/doc-detective/commit/f28c57582c603af39f23d0816e2ff4c1f3323b94))
* **cli:** deep-merge DOC_DETECTIVE_CONFIG into resolved tests' config ([3c3dcd0](https://github.com/doc-detective/doc-detective/commit/3c3dcd098f0986ba0e7fe48bdcd43074f999a045))
* **cli:** explain a dry run that finds no tests ([ad2a46c](https://github.com/doc-detective/doc-detective/commit/ad2a46c027aaff77cec63343e134b1caabfa6491))
* **cli:** explain invalid specs and bad settings without noise ([98d7d8c](https://github.com/doc-detective/doc-detective/commit/98d7d8c3839a9954e68982fd462e8a980728cd76))
* **cli:** follow patternProperties to suggest keys, and keep raw reasons bare ([edd5820](https://github.com/doc-detective/doc-detective/commit/edd5820145a2508807dd62b153c95d88a73cc5e1))
* **cli:** format DOC_DETECTIVE_API resolved-test errors like the rest ([627937d](https://github.com/doc-detective/doc-detective/commit/627937d97c9ed1d32805e2ea0df59269177952a7))
* **cli:** give the reason for every spec skipped after detection ([6a0dd07](https://github.com/doc-detective/doc-detective/commit/6a0dd0778bc48dc64ec79be1af8adb391d7b5a00))
* **cli:** ignore a maintenance tag that holds another major ([c252597](https://github.com/doc-detective/doc-detective/commit/c25259782f49fe7d930bc50807ddda2493806334))
* **cli:** keep a cut string's quotes, and log raw config errors at debug ([2a673f0](https://github.com/doc-detective/doc-detective/commit/2a673f036993337b50cb119832a9373676bbde4c))
* **cli:** keep required keys beside deeper errors, and raw errors for -d ([1cdf4a1](https://github.com/doc-detective/doc-detective/commit/1cdf4a15c54083bc2da0ec2a1f2b360a2030b7d1))
* **cli:** keep terminal examples out of the generated reference ([e4244f3](https://github.com/doc-detective/doc-detective/commit/e4244f374b6c4f85db0c0001beb1acdd63bd2daf))
* **cli:** keep the spinner out of interrupts and NO_COLOR ([0bbe5b8](https://github.com/doc-detective/doc-detective/commit/0bbe5b889f921c5d2ed80c6dd10bc8949e5b1b36))
* **cli:** keep version metadata when its own package.json is partial ([b99eebd](https://github.com/doc-detective/doc-detective/commit/b99eebd0c82638f284fe5e09797b702fcc1cf405))
* **cli:** log the raw schema errors of a merged spec at debug only ([a7fe536](https://github.com/doc-detective/doc-detective/commit/a7fe536be99e983a9c1aeeb6e914ca8ddb218e1f))
* **cli:** name a spec-level reason when every spec skips ([1cd08dd](https://github.com/doc-detective/doc-detective/commit/1cd08ddd099ed5bbee3563ad0110e12637b092c0))
* **cli:** name each key DOC_DETECTIVE_API is missing ([31b7bac](https://github.com/doc-detective/doc-detective/commit/31b7bac49715635c5eba31a6b1bc06c93781822e))
* **cli:** name keys that can't be combined, not false schemas ([84d6fe2](https://github.com/doc-detective/doc-detective/commit/84d6fe2d93d9987903e93e5b2f141ec8d88311e0))
* **cli:** name the bad item in a list option's choices error ([83b7999](https://github.com/doc-detective/doc-detective/commit/83b79994be63d0c704406ae4aa2eaf29de64ddfb))
* **cli:** name the browser in per-context progress lines ([5ef9c6b](https://github.com/doc-detective/doc-detective/commit/5ef9c6bb830523b6bf54ff42f636d6916fa9944e))
* **cli:** name the keyword when a schema error has no message ([d18206d](https://github.com/doc-detective/doc-detective/commit/d18206df6b36793e8f8ae201a7e645adfa2f49e5))
* **cli:** never print an empty schema-error summary ([307a16c](https://github.com/doc-detective/doc-detective/commit/307a16c621a4b753ae8db180fd8eb8ca3f39583e))
* **cli:** never throw on a bad pattern, and name an unshowable object ([d99efb7](https://github.com/doc-detective/doc-detective/commit/d99efb747917ddb782e41d69d78a03fc85d39325))
* **cli:** print unknown for --version when the version can't be found ([087558e](https://github.com/doc-detective/doc-detective/commit/087558ee3bad74599b5d6ed4861d51580ca4da5a))
* **cli:** put the variable name in backticks in the boolean warning ([1424e03](https://github.com/doc-detective/doc-detective/commit/1424e03e37b88a60c6e33385c8a96c40fd8074f6))
* **cli:** read cacheDir from the --config file in install ([f026f40](https://github.com/doc-detective/doc-detective/commit/f026f40a6763674f65c23407dae575a91c6c0403))
* **cli:** repair the reference generator, and pin the runner's results file ([40130bf](https://github.com/doc-detective/doc-detective/commit/40130bfc4d0c4bf4555a25f9241fc75daeab9994))
* **cli:** shorten invalid-step names, and redact a remote config URL ([63f6d6d](https://github.com/doc-detective/doc-detective/commit/63f6d6d476badd7e7e40cb76974f32d36493fdf4))
* **cli:** show a function or bigint in a schema error without throwing ([5db6b19](https://github.com/doc-detective/doc-detective/commit/5db6b191a9e11c061070ea7204b28d9e72ffe403))
* **cli:** suggest keys from if-then branches, and say "must be" for one value ([4a76935](https://github.com/doc-detective/doc-detective/commit/4a76935fdec1f65f5a91a21e2df9729e0cac7659))
* **cli:** word a messageless not error, and type the log bridges ([1e627ae](https://github.com/doc-detective/doc-detective/commit/1e627ae13859c736f27a00289201194c6f1decf4))
* **common:** copy a closeSurface list in its normalizer ([d0aa354](https://github.com/doc-detective/doc-detective/commit/d0aa354280ffce6f4792a6ab4a070b57282614b9))
* **common:** copy a type key list in its normalizer ([006e852](https://github.com/doc-detective/doc-detective/commit/006e8527d2b0e48d37f6fa661837ebf327882674))
* **common:** copy stopRecord's object form in its normalizer ([fbe9583](https://github.com/doc-detective/doc-detective/commit/fbe958345cb8ee7ef133a17718cacfa0da830779))
* **common:** deep-copy closeSurface's references ([d041868](https://github.com/doc-detective/doc-detective/commit/d041868d14444d7bbce554d26e45299a2838207b))
* **common:** don't read a null find.click as a left click ([38c7192](https://github.com/doc-detective/doc-detective/commit/38c71920bcbcced8d6a20c1416c00adf2c3daa4d))
* **common:** fill a background tty's size in the effective step ([548e67c](https://github.com/doc-detective/doc-detective/commit/548e67c9b746f11f62ce58e3fdab444a7575b0ac)), closes [#846](https://github.com/doc-detective/doc-detective/issues/846)
* **common:** find Markdown attribute lists in linear time ([8da1f12](https://github.com/doc-detective/doc-detective/commit/8da1f123a167605ed56fccbdb62bfb1499919bc0))
* **common:** guard the startSurface normalizer against a missing descriptor schema ([db7a438](https://github.com/doc-detective/doc-detective/commit/db7a43827c5e7b278669d4ab7598f99b0f43eb41))
* **common:** keep a whole variable where a list goes until substitution ([b55bfc7](https://github.com/doc-detective/doc-detective/commit/b55bfc72a78f531798133d6f57643a361ed7e7b5))
* **common:** keep the startSurface normalizer loadable without its schema components ([eccce03](https://github.com/doc-detective/doc-detective/commit/eccce03c3bba84be85c714c973096e7a3338bf7a))
* **common:** keep v2 upgrades authored and place normalize errors ([fc089fa](https://github.com/doc-detective/doc-detective/commit/fc089fa8c745a82b614552cca9ad47af17d18f33))
* **common:** leave a startSurface descriptor of no known kind as it is ([588c8f5](https://github.com/doc-detective/doc-detective/commit/588c8f52cffe3f27c36f903b162906849b8046e9))
* **common:** leave whole-variable action values as authored ([b6f50f9](https://github.com/doc-detective/doc-detective/commit/b6f50f932ddf96bef269f9dfa7caf97b8d88aaa2))
* **common:** list a dragAndDrop locator's elementClass ([133a3be](https://github.com/doc-detective/doc-detective/commit/133a3bec4c488afac7d322e59c16044c420f3b06))
* **common:** make every normalizer pure ([4535d21](https://github.com/doc-detective/doc-detective/commit/4535d219bbccb1be166a9bd77237dadc0b8f237f))
* **common:** name a missing schema in applyDefaults, and skip nested if defaults ([35efdbb](https://github.com/doc-detective/doc-detective/commit/35efdbbe3a75d8b2671146225c90fd91937e07d5))
* **common:** publish only dist and minify bundled schemas ([5c50a87](https://github.com/doc-detective/doc-detective/commit/5c50a87d84fd81f6831d6b4e97442a2d23a6e97e))
* **common:** skip defaults in a nested object with a oneOf, as with an anyOf ([b4156ba](https://github.com/doc-detective/doc-detective/commit/b4156ba9694b39124a7a439b0310064a379438cf))
* **config:** close small gaps between the schemas and the tool ([f158565](https://github.com/doc-detective/doc-detective/commit/f158565f466d6ea641e4a12eba061736a79c4df8))
* **config:** close small gaps between the schemas and the tool ([3058099](https://github.com/doc-detective/doc-detective/commit/3058099084cb225c762b4805dcfc77e10425e534))
* **config:** close small gaps between the schemas and the tool ([44f8ec1](https://github.com/doc-detective/doc-detective/commit/44f8ec13c83675e54d610292b20005418e9e3d58))
* **config:** close small gaps between the schemas and the tool ([c4a1c04](https://github.com/doc-detective/doc-detective/commit/c4a1c04dd39c2ef0d3468e3ec37fd30dfbff1200))
* **config:** close small gaps between the schemas and the tool ([5078291](https://github.com/doc-detective/doc-detective/commit/50782916445f1c14f421c428fe2df7d049844f6b))
* **config:** close small gaps between the schemas and the tool ([01637e7](https://github.com/doc-detective/doc-detective/commit/01637e730142cf9e39a856e47c052d1d2ad63fa7))
* **config:** drop a null beforeAny, so it can't meet a beforeAll ([d734427](https://github.com/doc-detective/doc-detective/commit/d73442718d716e6e0331ac0f1efe78720160e968))
* **config:** drop env warnings an earlier run queued and never sent ([677a314](https://github.com/doc-detective/doc-detective/commit/677a3142ba687db53abc13e64656cbf0cac08953))
* **config:** fail on both debug names only when one is on, and warn in postinstall ([28122d4](https://github.com/doc-detective/doc-detective/commit/28122d4fbd3027b73e6bd7223b06e90f55a69d3a))
* **config:** give DOC_DETECTIVE_CONFIG the both-set error a file gets ([5169a45](https://github.com/doc-detective/doc-detective/commit/5169a451f3ca5998073fc47965e58d6f1270d30e))
* **config:** let the merged logLevel decide the beforeAny warning ([3fc6ea2](https://github.com/doc-detective/doc-detective/commit/3fc6ea23933c5828f9ddd0026bc2e410dfc6dc58))
* **config:** log DOC_DETECTIVE_CONFIG as validated, with beforeAny renamed ([77dc1d7](https://github.com/doc-detective/doc-detective/commit/77dc1d79dcef7cb885229867472800771aa8eb3a))
* **config:** merge a v2 config source in its v3 form ([7fd7f07](https://github.com/doc-detective/doc-detective/commit/7fd7f07176b8a5411d222fb912c722fade743a91))
* **config:** rename beforeAny in each config source before merging ([5c4f0b0](https://github.com/doc-detective/doc-detective/commit/5c4f0b01f0661237df40dfaae60a6646ed7c0fb7))
* **config:** say which debug variable is on when both names are set ([2ac7e66](https://github.com/doc-detective/doc-detective/commit/2ac7e66cb7ae3762e4529a364e5a8f163b746a9e))
* **config:** treat a null beforeAll as absent when renaming beforeAny ([6d1d123](https://github.com/doc-detective/doc-detective/commit/6d1d123b9407bb7000339406d6ad315eac17ef64))
* **config:** treat a null beforeAny as absent ([d4a5555](https://github.com/doc-detective/doc-detective/commit/d4a5555af6d132dde9081797145bf24620053817))
* **config:** treat a null beforeAny in DOC_DETECTIVE_CONFIG as absent ([79712b2](https://github.com/doc-detective/doc-detective/commit/79712b24d3470fc6c05a9bc9ce07eec7c541c56f)), closes [#829](https://github.com/doc-detective/doc-detective/issues/829)
* **core:** find bundled schemas from the package root ([ddd2325](https://github.com/doc-detective/doc-detective/commit/ddd23258f078414b02aee985205581c94905ced3))
* **core:** keep internal and v2 steps working under strict keys ([5ebd6b8](https://github.com/doc-detective/doc-detective/commit/5ebd6b83544c6535c9443c23fa3552d5e7a9a624))
* **core:** leave the caller's config unchanged in setConfig ([fdffe23](https://github.com/doc-detective/doc-detective/commit/fdffe23cec18423f8e73dad16103859e39b1b4c6))
* **core:** name a tag-only near match in the drift hint ([9c2583b](https://github.com/doc-detective/doc-detective/commit/9c2583bdd4c3f0c83fcc09c5a594a30b64f7ef88))
* **core:** normalize whole-variable actions after substitution ([1dc01e6](https://github.com/doc-detective/doc-detective/commit/1dc01e6cb958160dd4876b09c960b989028a556c))
* **core:** only upgrade steps merged from before and after files ([ee091e9](https://github.com/doc-detective/doc-detective/commit/ee091e97e7ecc98ce159968a3c10880596b8e08e))
* **core:** read only real env vars when substituting variables ([7b6c633](https://github.com/doc-detective/doc-detective/commit/7b6c6335c9dc10f2d30228f91ea047fc93c1394f))
* **core:** resolve against a folder with a dot in its name before it exists ([cb2b5e8](https://github.com/doc-detective/doc-detective/commit/cb2b5e8122468c8521e33a74b2e2fda7069ed98a))
* **detection:** drop a regex statement that a container already found ([35283c2](https://github.com/doc-detective/doc-detective/commit/35283c2d4d38c055b35cd03b67e11269da866f33))
* **detection:** give each built-in its own copy of the shared definitions ([ad89131](https://github.com/doc-detective/doc-detective/commit/ad891312fb175c7f7e0969c8835b41546bcef8d9))
* **detection:** keep HTTP header values that contain spaces ([2f085a5](https://github.com/doc-detective/doc-detective/commit/2f085a54b871e5cafa9fec3dba57a6ed82c33b98))
* **detection:** keep selector statements in document order ([ec91a47](https://github.com/doc-detective/doc-detective/commit/ec91a47d0c0891517de47d7f5a61f4123bf58871))
* **detection:** read a Markdown attribute list of any length ([ebb76cb](https://github.com/doc-detective/doc-detective/commit/ebb76cb6b4580873684944b7e19c2a53875a4af2))
* **detection:** read an AsciiDoc language only from the source style ([dc0c547](https://github.com/doc-detective/doc-detective/commit/dc0c547f631ee1b204276b839124f0aae9647e9f))
* **detection:** reject a match capture on a definition without regex ([bb2b826](https://github.com/doc-detective/doc-detective/commit/bb2b826d8b28e5f3dcc1991131a3ba07a6ef9555))
* **detection:** return a copy from detectFileTypeFromContent ([27a6973](https://github.com/doc-detective/doc-detective/commit/27a6973b54800b271e8a9d6ca786e46f15c82bf6))
* **detection:** treat a node with no main text as empty ([0a5157b](https://github.com/doc-detective/doc-detective/commit/0a5157bcceac8e515a45421834977f9da5c80dd4))
* **detect:** skip .doc-detective folders when scanning inputs ([97c22ac](https://github.com/doc-detective/doc-detective/commit/97c22ac8d601f2ca3a4293a82e510500f54f03d1))
* **detect:** skip .doc-detective folders when scanning inputs ([8e673a9](https://github.com/doc-detective/doc-detective/commit/8e673a9f8d6b92fde6c7cab302cd1e84d51942bc))
* **detect:** skip .doc-detective folders when scanning inputs ([355dcae](https://github.com/doc-detective/doc-detective/commit/355dcaee177d16a1db2beb5db639dc24af1285dc))
* **find:** skip near matches where nothing reports them ([bf96147](https://github.com/doc-detective/doc-detective/commit/bf96147ec122919091311ed7f334291424063071))
* handle an unknown own version in the update check and verified-by ([388eaaf](https://github.com/doc-detective/doc-detective/commit/388eaaf7f7e102246358c973a9257b173fde25e2))
* **hints:** lead the gitignore hint with the outputDir you set ([ee2bde7](https://github.com/doc-detective/doc-detective/commit/ee2bde754419b5ffea735d1694cbd5804c6cf78e))
* **hints:** lead the gitignore hint with the outputDir you set ([5f641a9](https://github.com/doc-detective/doc-detective/commit/5f641a915e2b62610f3e2a7b0820bce1b378c057))
* **hints:** lead the gitignore hint with the outputDir you set ([2097431](https://github.com/doc-detective/doc-detective/commit/2097431200fe95d578dfb48e54d04ddefaf5657f))
* **hints:** lead the gitignore hint with the outputDir you set ([c936ce3](https://github.com/doc-detective/doc-detective/commit/c936ce3485075a1958c96e2b26ff1513bb717121))
* **hints:** lead the gitignore hint with the outputDir you set ([efec960](https://github.com/doc-detective/doc-detective/commit/efec960f185771db17a26bc1d30ea79b0f431017))
* **html:** find the automatic recording by the runner's markers ([ca0cdbf](https://github.com/doc-detective/doc-detective/commit/ca0cdbfa91e79e066a4f626eb7f8e9c425df92e7))
* **html:** find the automatic recording by the runner's markers ([6678beb](https://github.com/doc-detective/doc-detective/commit/6678bebcffbbbabdda612fc819bdcad19dab9421))
* **html:** find the automatic recording by the runner's markers ([2d56e84](https://github.com/doc-detective/doc-detective/commit/2d56e845a78aeb265a1a09aa1326ec7274aa632b))
* **html:** find the automatic recording by the runner's markers ([6d73b24](https://github.com/doc-detective/doc-detective/commit/6d73b2458e864939c6331dd2a6a78e939838ddbc))
* **html:** find the automatic recording by the runner's markers ([7cab448](https://github.com/doc-detective/doc-detective/commit/7cab4481f9f516000d15c1e283564dc71792f548))
* **html:** find the automatic recording by the runner's markers ([3f80194](https://github.com/doc-detective/doc-detective/commit/3f8019407a0f1bb2ecc5c1aeaee55b2c9c5ba56c))
* **html:** find the automatic recording by the runner's markers ([33e1de2](https://github.com/doc-detective/doc-detective/commit/33e1de23cb41e50cc34119138cf8af879d5707af))
* **html:** find the automatic recording by the runner's markers ([d4783ac](https://github.com/doc-detective/doc-detective/commit/d4783acb3006d960279247b14b588b77c0be5ce4))
* **html:** show a recording's badge when its result has no reason ([6eafefe](https://github.com/doc-detective/doc-detective/commit/6eafefe8e600dcfc3479d9c16ea8d5aeac46b463))
* **html:** show the run's start time and environment in the report header ([d35e8d1](https://github.com/doc-detective/doc-detective/commit/d35e8d12c9f45cc05333c0d81d95b998c23dea63))
* **html:** show the run's start time and environment in the report header ([3b662e9](https://github.com/doc-detective/doc-detective/commit/3b662e9294aba42d151af5906cbb57ab4a8d83fb))
* **html:** show the run's start time and environment in the report header ([719e2be](https://github.com/doc-detective/doc-detective/commit/719e2be1d05d11e42a315e835340e0fb198042fb))
* **html:** style the automatic recording's label as a panel head ([aba3e2f](https://github.com/doc-detective/doc-detective/commit/aba3e2f5e77e6887092164cf5cead4edb4745868))
* **html:** style the automatic recording's label as a panel head ([1e93850](https://github.com/doc-detective/doc-detective/commit/1e93850c4b6549a7197de1837eef9dc5de59a92c))
* **http:** default validateAgainstSchema after the openApi merge ([61f5dbf](https://github.com/doc-detective/doc-detective/commit/61f5dbf4423ee815124041027f808cbf19c8e8de))
* **http:** leave an httpRequest's request and response data unresolved ([39a8002](https://github.com/doc-detective/doc-detective/commit/39a800293f0af040b2d6b616e9b2205ec557061d))
* **httpRequest:** trim the origin's trailing slashes in linear time ([2e7541c](https://github.com/doc-detective/doc-detective/commit/2e7541c6040ac416be4b734482b5e6e942e9a30d))
* **messages:** one style for step failure, skip, and deprecation messages ([5122152](https://github.com/doc-detective/doc-detective/commit/512215212dcb1a82b1bd105f342513b94d88b0ba))
* **output:** mask the URL encoding that also escapes ~, and document masking's edges ([3ef6585](https://github.com/doc-detective/doc-detective/commit/3ef6585bed84b068c618f2c499e9b33dcf9ca0f5))
* **output:** name every variable that shares a masked value ([c9236f5](https://github.com/doc-detective/doc-detective/commit/c9236f57578b63fcb520bb9030ac68d6c8bcd79c))
* **output:** start each run with no noted references, and keep Basic auth's mask on the secret ([ed86c07](https://github.com/doc-detective/doc-detective/commit/ed86c071718c845cd243a03c8d242cf0cf0bea52))
* **recording:** word a device recording's skip where it fails to start ([2ce0449](https://github.com/doc-detective/doc-detective/commit/2ce04493912098465c43ef2dc96467003e0dbde1))
* **recording:** word a device recording's skip where it fails to start ([d595777](https://github.com/doc-detective/doc-detective/commit/d5957777da055d68801840b336285f148022bd56))
* **recording:** word a device recording's skip where it fails to start ([2cb54e7](https://github.com/doc-detective/doc-detective/commit/2cb54e7c40143177fcc908b7db85a6d055ec2319))
* **record:** keep the viewport's size while Chrome records a tab ([20a348d](https://github.com/doc-detective/doc-detective/commit/20a348d1dc29034847dfc8a0ce26e99e2e4c8af1))
* **record:** keep the viewport's size while Chrome records a tab ([55a9628](https://github.com/doc-detective/doc-detective/commit/55a9628b93bcac3e324c909324b49dfffaf1d5ad))
* **record:** name an empty chunk when saving a browser recording ([39e6771](https://github.com/doc-detective/doc-detective/commit/39e6771832aa1c77a60b8c0b7316630efa1e06dc))
* **record:** name an empty chunk when saving a browser recording ([818f293](https://github.com/doc-detective/doc-detective/commit/818f2933c889bd90894884e3b7256ada005d2a19))
* **record:** point headless Chrome on ffmpeg at the browser engine ([7078851](https://github.com/doc-detective/doc-detective/commit/7078851498670c82681929b8923f27432ade93a5))
* **record:** point headless Chrome on ffmpeg at the browser engine ([3e9ac05](https://github.com/doc-detective/doc-detective/commit/3e9ac052c0cd0a4fc744493185a9d9b3e23c5831))
* **record:** size a browser recording by its steady frames ([b8a162d](https://github.com/doc-detective/doc-detective/commit/b8a162d98226c02c748cdf9bb692ab0656bd7b95))
* **record:** start Xvfb on a free display ([a9eaf10](https://github.com/doc-detective/doc-detective/commit/a9eaf100d6bf2f685403cb0174921032e44ca824))
* **record:** start Xvfb on a free display ([f0e1379](https://github.com/doc-detective/doc-detective/commit/f0e13795bf138b243eac5a7064f8695905755107))
* **report:** declare result fields on the step's common keys ([a78d3db](https://github.com/doc-detective/doc-detective/commit/a78d3dbf2b209680144b92e7a5415039aca2778d))
* **report:** don't let a worse recording result keep a milder one's description ([f1129cd](https://github.com/doc-detective/doc-detective/commit/f1129cd3ba8dbc47098063d1b69b36a850cbbab5))
* **reporters:** label HTML report steps from common's stepActions ([83b517c](https://github.com/doc-detective/doc-detective/commit/83b517c72ca536895770eb1a6074ca1619ddb7ec))
* **reporters:** say a report couldn't be built when render() throws ([a637a35](https://github.com/doc-detective/doc-detective/commit/a637a35524f9712bfc43dba99ab992caac7e255d))
* **reporters:** say a report couldn't be built when render() throws ([c368e53](https://github.com/doc-detective/doc-detective/commit/c368e53fd389851a782a778e7cae86433a24ee37))
* **reporters:** separate render errors from write errors ([d633aea](https://github.com/doc-detective/doc-detective/commit/d633aea0281dfed536f45461bb5b388108867516))
* **reporters:** separate render errors from write errors ([48f5be6](https://github.com/doc-detective/doc-detective/commit/48f5be6c232cdddcc9cf34f882b5563f8c82f7d6))
* **reporters:** separate render errors from write errors ([96b5ae7](https://github.com/doc-detective/doc-detective/commit/96b5ae7de491e4c3cffdaa81f67285635d22618e))
* **reporters:** uppercase the HTTP method in HTML report labels ([5845fdf](https://github.com/doc-detective/doc-detective/commit/5845fdfc166a88ea6670970067c093e413e81cdd))
* **report:** leave docDetectiveVersion out when the version is unknown ([58fdb14](https://github.com/doc-detective/doc-detective/commit/58fdb14ed376f43a9a26a35cebf759dbe0f78c97))
* **runner:** turn automatic capture off in hosted runs ([1bca284](https://github.com/doc-detective/doc-detective/commit/1bca284fbaf60b57baff6584f1e6c1e25371dd40))
* **runner:** word every skip reason as `Skipped: <reason>.` ([faacd10](https://github.com/doc-detective/doc-detective/commit/faacd1082a340a63006747273409b4a0a9225db3))
* **runner:** word every skip reason as `Skipped: <reason>.` ([0e85324](https://github.com/doc-detective/doc-detective/commit/0e8532455c7a7424a3d8415a40d187282825927d))
* **runner:** word every skip reason as `Skipped: <reason>.` ([c829270](https://github.com/doc-detective/doc-detective/commit/c829270706fbb1d86ff04fe288eacdbbf34542e8))
* **runShell:** name a missing package root in the PTY probe ([9d727c9](https://github.com/doc-detective/doc-detective/commit/9d727c9f6f610317542967a70f445356826ea247))
* **runtime:** pin just-in-time runtime dependencies to exact versions ([0384b01](https://github.com/doc-detective/doc-detective/commit/0384b0169dec361cc54a2c3b3a6e482ec4661b8b)), closes [#722](https://github.com/doc-detective/doc-detective/issues/722)
* **runtime:** read the debug flag when logging, not at import ([8232d86](https://github.com/doc-detective/doc-detective/commit/8232d861a34cb1bb82309183b7e1a298e7e4bd0d))
* **runtime:** reject prerelease runtime pins ([73c66d3](https://github.com/doc-detective/doc-detective/commit/73c66d3840d088c236ab3b9c4c03408045192e5e))
* **runtime:** remember when the package root isn't found ([2101174](https://github.com/doc-detective/doc-detective/commit/210117455c6943bf736fcba99a51accc806321b1))
* **runtime:** update outdated cached Chrome runtime before getRunner starts Appium ([2c05073](https://github.com/doc-detective/doc-detective/commit/2c050736ff908697b1ff0ecda1c6ce01657a459d))
* **schemas:** allow retry in onSkip again ([c40e986](https://github.com/doc-detective/doc-detective/commit/c40e986ea7e9f89ff7ca7ad2d4db22e6e2947d01))
* **schemas:** backtick the unknown action and its suggestion ([111f3b8](https://github.com/doc-detective/doc-detective/commit/111f3b8801191dcddf03c2fb08041db38ea682f5))
* **schemas:** echo the authored boolean in the click error ([9ce0cc2](https://github.com/doc-detective/doc-detective/commit/9ce0cc2ed9c988df0a245680e1921e39862e4cdc))
* **schemas:** keep authored booleans and numbers through coercion ([2380d55](https://github.com/doc-detective/doc-detective/commit/2380d559a14d56fede0be8059ed0065b0595895e))
* **schemas:** keep variables as strings, and regenerate the CLI reference ([9ef7e14](https://github.com/doc-detective/doc-detective/commit/9ef7e14e4556ac3afe366bbb238284953fc6e120))
* **schemas:** list number first in wait's type array ([cd66e7c](https://github.com/doc-detective/doc-detective/commit/cd66e7cef91941fac1dea924547b105b576fa1bf))
* **schemas:** name the locator a find.type can't set ([05c23ef](https://github.com/doc-detective/doc-detective/commit/05c23ef87f5abe1936acb7c229f22cfe3e7fb8ce))
* **screenshot:** resize to a reference during the default recording ([a45ea4b](https://github.com/doc-detective/doc-detective/commit/a45ea4bd9fd73adf7a7fcdbb9abb0f210f9c940c))
* **screenshot:** resize to a reference during the default recording ([1c6179a](https://github.com/doc-detective/doc-detective/commit/1c6179ae3e8b8bc6a3e4589aa8a87eaf6f4ffacf))
* **screenshot:** resize to a reference during the default recording ([80509d6](https://github.com/doc-detective/doc-detective/commit/80509d60e5b87625fbd864c3459c94638c8d703b))
* **screenshot:** skip screenshot: false before loading the image libraries ([3726182](https://github.com/doc-detective/doc-detective/commit/37261826b8d41c4e1e76dee6c29b6537eeae16b2))
* **scripts:** suggest ADR numbers from 01000, past the reserved range ([96a5069](https://github.com/doc-detective/doc-detective/commit/96a506936c2b1ecf835abb394eb7f5c0c5d61001))
* **startSurface:** fail every app workingDirectory, including "." ([d211274](https://github.com/doc-detective/doc-detective/commit/d21127425e9e430008858563a60fb1c1822409a5))
* **telemetry:** replace every space in flattened summary keys ([25af89c](https://github.com/doc-detective/doc-detective/commit/25af89c4e3a7a11afe3057b3d92335184d607530))
* **telemetry:** send a runTests event even when results have no summary ([cb6308e](https://github.com/doc-detective/doc-detective/commit/cb6308ebe3376992e7db3c560dd99d8217c9fea9))
* **telemetry:** send core_version as unknown when its own version can't be read ([aa45e30](https://github.com/doc-detective/doc-detective/commit/aa45e30caed6e6d4811eae9a007bdad5dce401e6))
* **wait:** name the variable that didn't resolve ([40de8ce](https://github.com/doc-detective/doc-detective/commit/40de8ce0bd1edc3a9cf4dbead2c7ede079e1597d))


### Features

* **agents:** pin agent-tools to the v2 tag ([c6405c0](https://github.com/doc-detective/doc-detective/commit/c6405c0c99e420b178ff526aa2bdc8b6b85adffb))
* **cli:** announce interrupts, and add --no-input ([c0ac524](https://github.com/doc-detective/doc-detective/commit/c0ac524b85b290af67ceb46232a3fbab069f838f))
* **common:** export stepActions and publish per-schema files ([b647ea4](https://github.com/doc-detective/doc-detective/commit/b647ea44d11737301552d2b343645137d8fabf58))
* **container:** ship Xvfb in the Linux image ([1c4b27c](https://github.com/doc-detective/doc-detective/commit/1c4b27cb561daf4581f0b9722d752d5c6f8f8b22))
* **detection:** parse HTML, DITA, and AsciiDoc for selectors ([730dd7a](https://github.com/doc-detective/doc-detective/commit/730dd7a8e8fc9bdf1ac2c61b2bff9c0d2b2c25f7))
* **find:** classify a failed automatic recording, and promise the fields ([790ccd6](https://github.com/doc-detective/doc-detective/commit/790ccd6fa66a6e0afd8cfa7e342ef39aa03ef8f4))
* **find:** report near matches and structured failure fields ([b28a3c8](https://github.com/doc-detective/doc-detective/commit/b28a3c8393e277b90f87e8768ecab0527637473b))
* **html:** show automatic screenshots and recordings in the HTML report ([0b56afa](https://github.com/doc-detective/doc-detective/commit/0b56afae85961e46ef5d3555521959d2a939b5ef))
* **html:** show automatic screenshots and recordings in the HTML report ([b33591f](https://github.com/doc-detective/doc-detective/commit/b33591f7b27087be6f3588be72e01f735b67a271))
* **html:** show automatic screenshots and recordings in the HTML report ([9e1db79](https://github.com/doc-detective/doc-detective/commit/9e1db79f857632a621ed46c256db0980de4d2f9d))
* **html:** show automatic screenshots and recordings in the HTML report ([4f797aa](https://github.com/doc-detective/doc-detective/commit/4f797aabb88866f21d1a6ee68396353685ebdc83))
* **html:** show automatic screenshots and recordings in the HTML report ([71d0561](https://github.com/doc-detective/doc-detective/commit/71d05616d2f47ce1c6c01b85eda8c20eabea1f19))
* **html:** show automatic screenshots and recordings in the HTML report ([437aa85](https://github.com/doc-detective/doc-detective/commit/437aa85bebcb9f6bf5c2a8b88dd83744dca55428))
* **html:** show automatic screenshots and recordings in the HTML report ([64f8a2f](https://github.com/doc-detective/doc-detective/commit/64f8a2fae74a64edf6fd757ca731a0f83e752a42))
* **html:** show automatic screenshots and recordings in the HTML report ([22d10e5](https://github.com/doc-detective/doc-detective/commit/22d10e52d584c49db21f00fc93cd751801b63592))
* **html:** show automatic screenshots and recordings in the HTML report ([9ba0165](https://github.com/doc-detective/doc-detective/commit/9ba01657403dcaa23a02be6a42c9385cba8dc0f0))
* **html:** show automatic screenshots and recordings in the HTML report ([43d3330](https://github.com/doc-detective/doc-detective/commit/43d33301ad500a6a4183e7343e1dbdabfae79a9f))
* **html:** show automatic screenshots and recordings in the HTML report ([b535f3c](https://github.com/doc-detective/doc-detective/commit/b535f3cd7065aff7258c174a9b99a4241bd12e49))
* **lsp:** read inline statements the way the runner does ([b864537](https://github.com/doc-detective/doc-detective/commit/b8645376836b98909894edf8c32fb8487617d1a0))
* **reporters:** write a Markdown summary into the run folder ([179aa83](https://github.com/doc-detective/doc-detective/commit/179aa83b26fc29ed13330e3a4b67e851dd549b49))
* **reporters:** write a Markdown summary into the run folder ([cecdd2a](https://github.com/doc-detective/doc-detective/commit/cecdd2aff8af1b03b1a92dff72074cea485ae100))
* **reporters:** write a Markdown summary into the run folder ([5aa1cb8](https://github.com/doc-detective/doc-detective/commit/5aa1cb8ba079616680aa7b2b0ccb8c73f7650407))
* **reporters:** write a Markdown summary into the run folder ([68efd27](https://github.com/doc-detective/doc-detective/commit/68efd27961e90c913e7861b983c22ccbc33fd03d))
* **runner:** report nothing_tested and interrupted outcomes ([4b830ae](https://github.com/doc-detective/doc-detective/commit/4b830ae864370d723606c7263d3dafba01339a7f))
* **runner:** report nothing_tested and interrupted outcomes ([84c8f48](https://github.com/doc-detective/doc-detective/commit/84c8f48f4b1eddffa0cc90822ab02e2845516f92))


### Reverts

* **record:** leave the window alone while Chrome records a tab ([adfdc00](https://github.com/doc-detective/doc-detective/commit/adfdc005b97025d0876e0cb0be59c231e5d5fac4))
* **record:** leave the window alone while Chrome records a tab ([f5112c4](https://github.com/doc-detective/doc-detective/commit/f5112c4234118a8d47dd6eec6c30902e0cf1941c))
* **runner:** move the runner outcome reasons to their own PR ([471cc8f](https://github.com/doc-detective/doc-detective/commit/471cc8f2b9bbae0bb499c67c35acac059828a251))


### BREAKING CHANGES

* `runTests()` rejects invalid specs instead of skipping
them with a warning. Set `exitOnFail: false` to skip them, as in 4.x.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `doc-detective lsp` and `doc-detective runner` reject
the global flags --json, -q, -d, -l, --no-color, and --no-input.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* relative paths in the user config, DOC_DETECTIVE_CONFIG,
and DOC_DETECTIVE no longer resolve against the project config's folder,
and a relative apiKeyFile or apiTokenFile in a config file resolves
against that file's folder, not the current directory.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `--plain` with `--json`, `--output -`, or `--dry-run`
(or config `output: "-"` or `dryRun: true`) exits 2. `--output -` no
longer also writes a config `output` file.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a context's automatic recording is its `autoRecording` field,
not steps in `contexts[].steps`, so `~autorecord` and the runner's markers are
gone from the report. A passing recording no longer makes an all-SKIPPED context
PASS, so a run where every test is like that exits 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a context that names no browser uses Chrome before Firefox, and a record context with no browser now runs headless.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a context that names no browser uses Chrome before Firefox, and a record context with no browser now runs headless.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* values of environment variables a run uses appear as ***NAME*** in logs, reports, and results. List variables that aren't secret in publicVariables on the config, a spec, or a test.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a cookie path or directory that's empty or blank, or a
goTo, checkLink, or httpRequest URL that starts with //, makes the spec
invalid, and the run exits 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a find.click object takes only button and duration, and
find.click can't be a whole variable. Move locators and timeout onto
find itself, and write the button name or true instead of a variable.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* An empty `reporters` list in config means no reporters,
instead of the defaults.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* A step-level `onSkip` entry with `retry` now makes the
spec invalid, and `validate()` rejects a config_v3 object that sets both
`beforeAll` and `beforeAny`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* Setting both DOC_DETECTIVE_DEBUG and
DOC_DETECTIVE_RUNTIME_DEBUG exits 2. A relative output or cacheDir in
DOC_DETECTIVE_CONFIG resolves against the working directory, and one in the
user config resolves against the user config's folder.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a goTo or httpRequest timeout of 0 or less makes the spec
invalid, and the run exits 2. Remove it or set the milliseconds to wait.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a timeout of 0 on runShell, runCode, or a startSurface
process or app descriptor makes the spec invalid (exit 2), with
"timeout: must be >= 1". Version 4 treated it as the 60000 default in
runShell and runCode. Leave the key out to use the default.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a saveCookie or loadCookie string with a folder but no
.txt file name, or exactly ".txt", exits 2 instead of failing the step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* "click": true and "click": false, a find.click string
other than left, right, or middle, a find.type with a locator, and a
negative browser timeout or inputDelay make the spec invalid, so the run
exits 2. Quote the text to click it: "click": "true".
* report steps show the effective browser step. A
find.click that clicks appears as {button, duration}, so read
find.click.button. A type step's keys is always a list. A swipe
direction appears as {direction, distance, duration}.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* --reporters no longer takes space-separated names; use one
comma-separated list (-r terminal,html). Repeating -r, -i, -t, -s, or
install agents --agent exits 2. Config reporters accepts only terminal,
json, html, runFolder, junit, and markdown, spelled exactly. runTests returns
an empty report rather than null when it finds no tests, and a dry run no
longer prints its plan to stdout.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a goTo or httpRequest URL that only contains a variable,
such as "foo $X", is invalid; start it with the variable, http://,
https://, or /. httpRequest request.headers values must be strings. A
saveCookie or loadCookie object path without a directory resolves under
outputDir, not the spec's folder.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a negative wait or runShell/runCode timeout makes a spec
invalid (exit 2), and a timeout of 0 now times out at once instead of
using 60000. startSurface and surface reject "browser": "edge", which used
to open Chrome, and a bare "edge" surface names a process. A device
descriptor with orientation, udid, or provider is invalid. Reports show
the effective step for these actions, such as "wait": 5000 for
"wait": true and ["web"] for "closeSurface": "web".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `screenshot: true`, `screenshot: {}`, and `record: true`
write to `outputDir` instead of the current folder. URL-reference captures
move to the run folder. Relative paths in a spec loaded from a URL resolve
against `outputDir`. Reports show the effective capture step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* --cache-dir now beats DOC_DETECTIVE_CACHE_DIR. DOC_DETECTIVE
is deprecated, ranks below DOC_DETECTIVE_CONFIG and flags, and its container
key no longer allows unsafe steps. A config-level loadVariables file no longer
overrides shell variables. A config file's relative output and cacheDir
resolve against the config file. DOC_DETECTIVE_* booleans read 0, false, no,
and off as off, so DOC_DETECTIVE_SKIP_AUTO_UPDATE=0 checks for updates.
./browser-snapshots is no longer used. The JS API no longer reads
DOC_DETECTIVE.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* report steps show the effective object form. A step
written as "goTo": "https://example.com" reports goTo as an object with
url, timeout, params, and waitUntil, so read goTo.url instead of goTo.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* The config key `beforeAny` is renamed `beforeAll`.
`beforeAny` still works with a warning, but a config that sets both now
exits 2, and the v2 config upgrade and the resolved config carry
`beforeAll` instead of `beforeAny`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* Config validation errors have a new text. The CLI prints
`Error: Invalid config in <source>:`, one line per problem, and a reference
link, instead of AJV's raw error string. The JS API throws `Invalid config:`
with the same lines, instead of `Invalid config object: … Exiting.` Invalid
specs are named relative to the working directory.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* A step-level `stop: "spec"`, `stop: "run"`, or
`goToTest`, and a test-level `stop: "run"`, `retry`, or `goToStep`, now
make the spec invalid, so the CLI exits 2. Version 4 downgraded the stop
scopes with a warning and ignored the rest.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* with step detection on, a default config detects
different steps. AsciiDoc and HTML now detect steps, and DITA detects
screenshots, requests, and code blocks. Statements and steps inside code
samples no longer run, json code blocks no longer become runCode steps,
and bold text is captured as it renders. The DITA <data name="step"> form
is gone. Tests without a testId get new generated IDs when their steps
change. The upgrade guide lists every difference.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* custom and executable file types, their
inlineStatements, and their markup definitions reject unknown keys. Before,
any object with extensions passed as an executable file type, so these
keys were never checked. A markup definition needs regex or exactly one
selector kind, string actions must be action names, and an executable
file type can't have markup. Action objects are now checked as steps only
after $n replacement, as detection already did.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* with step detection on, a ```py or ```js fence in Markdown
now becomes a runCode step. The step is still unsafe, so it runs only with
allowUnsafeSteps. A test without its own testId gets a new generated ID when
it gains the step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* with step detection on, a Markdown typing instruction
with a capitalized verb, such as `Type "kittens"`, now becomes a type
step. A test without its own testId gets a new generated ID when it
gains a step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* doc-detective no longer exports detectTests, detectAndResolveTests,
resolveTests, readFile, or resolvePaths, and the doc-detective/cli path is gone. The
json and html reporters' file suffix is now an ISO-style run ID.
* a run where every spec is SKIPPED now exits 2 instead of 0. Limit
platform-only jobs to their platform, or use --no-exit-on-fail.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* conditions with a broken or empty jq() query, or that are only
text such as an unset $VAR, are now false. A step with two actions, a duplicate
testId in a spec, and a missing before or after file now make the spec invalid, and
exit 2. A failed evaluation in step variables and object-shaped assertions now fail
the step.
* an unknown key on a spec or step, or in a click, runCode, record,
or dragAndDrop object, makes the spec invalid, so the run exits 2. So does an
invalid inline step or an invalid step in a before or after file. Use
--no-exit-on-fail to skip those specs while you fix them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* validating with report_v3 now requires `summary`. The fourth
--plain column prints the browser's name instead of `[object Object]`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* Doc Detective now needs Node.js 24.15 or later. Node.js 22 gets
an EBADENGINE warning at install and isn't supported.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a `.env` no longer overrides variables set in the shell. New
installs cache under XDG paths instead of ~/.doc-detective. The telemetry notice
prints once per machine on stderr rather than on every run.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* help text and error wording changed throughout, including the
`install` usage line that scripts could match.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* logs and warnings moved from stdout to stderr, and lose their
(INFO)-style labels by default. The terminal summary format changed, and
`See detailed results at` became `Results:` with a relative path. Use --json or
-o for machine-readable results. DOC_DETECTIVE_DEBUG now adds debug output to a
real run instead of replacing it with a dump: use `doc-detective debug` for
that. DEBUG now also turns on debug output. -l silent now silences the reporter.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a failed test now fails the run with exit code 1, and an empty
or invalid run exits 2. Use --no-exit-on-fail or exitOnFail: false to keep exit
0. --output now names the JSON results file, and a folder there is an error.
Use the new --output-dir and outputDir for folders. Runs no longer write
testResults-<timestamp>.json to the current directory by default.
--concurrent-runners needs a value: a number or `auto`. Invalid --shell,
--browser-fallback, --verification, --log-level, and --reporters values now
exit 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* the doc-detective-lsp and doc-detective-runner bins and the
install-agents alias are removed. Use `doc-detective lsp`, `doc-detective
runner`, and `doc-detective install agents`. `-a` and `-s` are removed from
`install agents`, and --silent from `install`, in favor of `-l silent`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* flags that don't apply to a subcommand are now rejected
there, such as `install browsers --reporters json`. Parse errors use
commander's wording, and `--dryRun`-style spellings no longer parse, except
`--logLevel`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.19](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.18...v5.0.0-v5-rc.19) (2026-11-13)


* feat(api)!: reject invalid specs from runTests() by default ([85f1e0c](https://github.com/doc-detective/doc-detective/commit/85f1e0c881fe389a82c00fe27c666779924e1d3e))


### Bug Fixes

* **api:** name exitOnFail in the invalid-specs error ([3c34d3e](https://github.com/doc-detective/doc-detective/commit/3c34d3e39a725983471be15f3a708efad01ed582))


### BREAKING CHANGES

* `runTests()` rejects invalid specs instead of skipping
them with a warning. Set `exitOnFail: false` to skip them, as in 4.x.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.18](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.17...v5.0.0-v5-rc.18) (2026-11-11)


* feat(outputs)!: name three boolean match outputs as statements ([f97db7c](https://github.com/doc-detective/doc-detective/commit/f97db7cf185b3cfeeca2519a35c7c8ee8a89dac4))
* feat(outputs)!: name three boolean match outputs as statements ([8703442](https://github.com/doc-detective/doc-detective/commit/870344217e69381335b2345b4b41d9d21eec8124))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([03d0a3e](https://github.com/doc-detective/doc-detective/commit/03d0a3ef5dadfab7f5a9b4cc1d3fa58908d8a624))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([33c55c5](https://github.com/doc-detective/doc-detective/commit/33c55c5e2f71fc3629bd26420cca21a2e62b5da1))
* feat(reporters)!: report the same results in every reporter ([46ffa0a](https://github.com/doc-detective/doc-detective/commit/46ffa0a8ee1fab1d323e3933e2dd2846bd3537e1))
* feat(reporters)!: report the same results in every reporter ([ed47784](https://github.com/doc-detective/doc-detective/commit/ed4778422c4c585d1a2031e848895891de32dde9))
* feat(schemas)!: reject keys that do nothing ([b5e88fb](https://github.com/doc-detective/doc-detective/commit/b5e88fb438e2295cdeb8370db8f05bdebf3742ce))
* feat(schemas)!: reject keys that do nothing ([3cebd3d](https://github.com/doc-detective/doc-detective/commit/3cebd3d809b8bdb05a1479e435003735ddc851da))
* fix(report)!: make every real report validate against report_v3 ([c96b449](https://github.com/doc-detective/doc-detective/commit/c96b449fb95763769743e9de3e82a28ad20b900a))
* fix(report)!: make every real report validate against report_v3 ([a4b3170](https://github.com/doc-detective/doc-detective/commit/a4b3170188e11951ab7860364972e39ca9f96d48))


### Bug Fixes

* **config:** close small gaps between the schemas and the tool ([44f8ec1](https://github.com/doc-detective/doc-detective/commit/44f8ec13c83675e54d610292b20005418e9e3d58))
* **config:** close small gaps between the schemas and the tool ([c4a1c04](https://github.com/doc-detective/doc-detective/commit/c4a1c04dd39c2ef0d3468e3ec37fd30dfbff1200))
* **config:** close small gaps between the schemas and the tool ([5078291](https://github.com/doc-detective/doc-detective/commit/50782916445f1c14f421c428fe2df7d049844f6b))
* **config:** close small gaps between the schemas and the tool ([01637e7](https://github.com/doc-detective/doc-detective/commit/01637e730142cf9e39a856e47c052d1d2ad63fa7))
* **core:** name a tag-only near match in the drift hint ([9c2583b](https://github.com/doc-detective/doc-detective/commit/9c2583bdd4c3f0c83fcc09c5a594a30b64f7ef88))
* **detect:** skip .doc-detective folders when scanning inputs ([8e673a9](https://github.com/doc-detective/doc-detective/commit/8e673a9f8d6b92fde6c7cab302cd1e84d51942bc))
* **detect:** skip .doc-detective folders when scanning inputs ([355dcae](https://github.com/doc-detective/doc-detective/commit/355dcaee177d16a1db2beb5db639dc24af1285dc))
* **html:** show the run's start time and environment in the report header ([3b662e9](https://github.com/doc-detective/doc-detective/commit/3b662e9294aba42d151af5906cbb57ab4a8d83fb))
* **html:** show the run's start time and environment in the report header ([719e2be](https://github.com/doc-detective/doc-detective/commit/719e2be1d05d11e42a315e835340e0fb198042fb))
* **recording:** word a device recording's skip where it fails to start ([d595777](https://github.com/doc-detective/doc-detective/commit/d5957777da055d68801840b336285f148022bd56))
* **recording:** word a device recording's skip where it fails to start ([2cb54e7](https://github.com/doc-detective/doc-detective/commit/2cb54e7c40143177fcc908b7db85a6d055ec2319))
* **reporters:** say a report couldn't be built when render() throws ([c368e53](https://github.com/doc-detective/doc-detective/commit/c368e53fd389851a782a778e7cae86433a24ee37))
* **reporters:** separate render errors from write errors ([48f5be6](https://github.com/doc-detective/doc-detective/commit/48f5be6c232cdddcc9cf34f882b5563f8c82f7d6))
* **reporters:** separate render errors from write errors ([96b5ae7](https://github.com/doc-detective/doc-detective/commit/96b5ae7de491e4c3cffdaa81f67285635d22618e))
* **runner:** word every skip reason as `Skipped: <reason>.` ([0e85324](https://github.com/doc-detective/doc-detective/commit/0e8532455c7a7424a3d8415a40d187282825927d))
* **runner:** word every skip reason as `Skipped: <reason>.` ([c829270](https://github.com/doc-detective/doc-detective/commit/c829270706fbb1d86ff04fe288eacdbbf34542e8))


### Features

* **reporters:** write a Markdown summary into the run folder ([cecdd2a](https://github.com/doc-detective/doc-detective/commit/cecdd2aff8af1b03b1a92dff72074cea485ae100))
* **reporters:** write a Markdown summary into the run folder ([5aa1cb8](https://github.com/doc-detective/doc-detective/commit/5aa1cb8ba079616680aa7b2b0ccb8c73f7650407))
* **reporters:** write a Markdown summary into the run folder ([68efd27](https://github.com/doc-detective/doc-detective/commit/68efd27961e90c913e7861b983c22ccbc33fd03d))


### BREAKING CHANGES

* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.17](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.16...v5.0.0-v5-rc.17) (2026-11-11)


### Bug Fixes

* **cli:** name the browser in per-context progress lines ([5ef9c6b](https://github.com/doc-detective/doc-detective/commit/5ef9c6bb830523b6bf54ff42f636d6916fa9944e))

# [5.0.0-v5-rc.16](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.15...v5.0.0-v5-rc.16) (2026-11-11)


### Bug Fixes

* **agents:** end the marketplace warning with a period, and split a long ADR sentence ([8533d2f](https://github.com/doc-detective/doc-detective/commit/8533d2f3f8a32a8b6514df97af82a2a89864c753))
* **agents:** pin agent-tools installs to the v1 tag ([c6878dd](https://github.com/doc-detective/doc-detective/commit/c6878ddc8f36c5d7a81683eccc687d7a43d387a2)), closes [#815](https://github.com/doc-detective/doc-detective/issues/815) [#854](https://github.com/doc-detective/doc-detective/issues/854)
* **common:** publish only dist and minify bundled schemas ([5c50a87](https://github.com/doc-detective/doc-detective/commit/5c50a87d84fd81f6831d6b4e97442a2d23a6e97e))
* **runtime:** pin just-in-time runtime dependencies to exact versions ([0384b01](https://github.com/doc-detective/doc-detective/commit/0384b0169dec361cc54a2c3b3a6e482ec4661b8b)), closes [#722](https://github.com/doc-detective/doc-detective/issues/722)
* **runtime:** reject prerelease runtime pins ([73c66d3](https://github.com/doc-detective/doc-detective/commit/73c66d3840d088c236ab3b9c4c03408045192e5e))
* **runtime:** update outdated cached Chrome runtime before getRunner starts Appium ([2c05073](https://github.com/doc-detective/doc-detective/commit/2c050736ff908697b1ff0ecda1c6ce01657a459d))


### Features

* **container:** ship Xvfb in the Linux image ([1c4b27c](https://github.com/doc-detective/doc-detective/commit/1c4b27cb561daf4581f0b9722d752d5c6f8f8b22))

# [5.0.0-v5-rc.15](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.14...v5.0.0-v5-rc.15) (2026-11-11)


* feat(cli)!: compose output modes, or refuse the ones that share stdout ([c08b113](https://github.com/doc-detective/doc-detective/commit/c08b11329e347a34fae1972707b1f2e36c1864f2))
* feat(outputs)!: name three boolean match outputs as statements ([1583d24](https://github.com/doc-detective/doc-detective/commit/1583d240f68dc1152747d7524883e774fc374df9))
* feat(report)!: rename the step's automatic screenshot field to autoScreenshotPath ([7fb56bf](https://github.com/doc-detective/doc-detective/commit/7fb56bf507f17244150c648516528c075ede394c))
* feat(reporters)!: report the same results in every reporter ([f7ef1f4](https://github.com/doc-detective/doc-detective/commit/f7ef1f43a3d7f40ad483519a2e44e8d475191a44))
* feat(schemas)!: reject keys that do nothing ([5a42812](https://github.com/doc-detective/doc-detective/commit/5a42812dba45dae1aea786d95844f50bebdd423d))
* fix(cli)!: reject global flags that lsp and runner can't honor ([93e5681](https://github.com/doc-detective/doc-detective/commit/93e568139a6cda9dc96b1dfce01aff1ae574875a))
* fix(config)!: resolve each relative path against the source that set it ([f72579c](https://github.com/doc-detective/doc-detective/commit/f72579c40d13d8ed09b40145b827acd6689642ea))
* fix(report)!: make every real report validate against report_v3 ([267d7e4](https://github.com/doc-detective/doc-detective/commit/267d7e4e710bf76d8ecbb3d150409e96001d1f60))


### Bug Fixes

* **config:** close small gaps between the schemas and the tool ([f158565](https://github.com/doc-detective/doc-detective/commit/f158565f466d6ea641e4a12eba061736a79c4df8))
* **config:** close small gaps between the schemas and the tool ([3058099](https://github.com/doc-detective/doc-detective/commit/3058099084cb225c762b4805dcfc77e10425e534))
* **core:** find bundled schemas from the package root ([ddd2325](https://github.com/doc-detective/doc-detective/commit/ddd23258f078414b02aee985205581c94905ced3))
* **detect:** skip .doc-detective folders when scanning inputs ([97c22ac](https://github.com/doc-detective/doc-detective/commit/97c22ac8d601f2ca3a4293a82e510500f54f03d1))
* **find:** skip near matches where nothing reports them ([bf96147](https://github.com/doc-detective/doc-detective/commit/bf96147ec122919091311ed7f334291424063071))
* **html:** show the run's start time and environment in the report header ([d35e8d1](https://github.com/doc-detective/doc-detective/commit/d35e8d12c9f45cc05333c0d81d95b998c23dea63))
* **messages:** one style for step failure, skip, and deprecation messages ([5122152](https://github.com/doc-detective/doc-detective/commit/512215212dcb1a82b1bd105f342513b94d88b0ba))
* **recording:** word a device recording's skip where it fails to start ([2ce0449](https://github.com/doc-detective/doc-detective/commit/2ce04493912098465c43ef2dc96467003e0dbde1))
* **record:** size a browser recording by its steady frames ([b8a162d](https://github.com/doc-detective/doc-detective/commit/b8a162d98226c02c748cdf9bb692ab0656bd7b95))
* **reporters:** say a report couldn't be built when render() throws ([a637a35](https://github.com/doc-detective/doc-detective/commit/a637a35524f9712bfc43dba99ab992caac7e255d))
* **reporters:** separate render errors from write errors ([d633aea](https://github.com/doc-detective/doc-detective/commit/d633aea0281dfed536f45461bb5b388108867516))
* **runner:** word every skip reason as `Skipped: <reason>.` ([faacd10](https://github.com/doc-detective/doc-detective/commit/faacd1082a340a63006747273409b4a0a9225db3))
* **schemas:** backtick the unknown action and its suggestion ([111f3b8](https://github.com/doc-detective/doc-detective/commit/111f3b8801191dcddf03c2fb08041db38ea682f5))


### Features

* **find:** classify a failed automatic recording, and promise the fields ([790ccd6](https://github.com/doc-detective/doc-detective/commit/790ccd6fa66a6e0afd8cfa7e342ef39aa03ef8f4))
* **find:** report near matches and structured failure fields ([b28a3c8](https://github.com/doc-detective/doc-detective/commit/b28a3c8393e277b90f87e8768ecab0527637473b))
* **reporters:** write a Markdown summary into the run folder ([179aa83](https://github.com/doc-detective/doc-detective/commit/179aa83b26fc29ed13330e3a4b67e851dd549b49))


### BREAKING CHANGES

* config `crawl`, `integrations.heretto[].fileMapping`, step
`breakpoint`, `$schema` inside `saveCookie`/`loadCookie`, and an app's
`startSurface.workingDirectory` are invalid (exit 2). The unknown-key
message changes from `unknown key 'x'. Did you mean y?` to
"unknown key `x`. Did you mean `y`?".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a routing failure no longer adds a step to the results;
the step that routed fails instead, and summary.steps no longer counts a
marker. A failed Doc Detective API run exits 2 instead of writing
{status, error} as results.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `$$stdioMatched`, `$$aspectRatioMatch`, and
`$$resolutionMatch` are now `$$stdioMatches`, `$$aspectRatioMatches`, and
`$$resolutionMatches`, with no alias. An old name resolves to nothing.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a step result's `autoScreenshot` is now
`autoScreenshotPath`. `autoScreenshot` on a step is invalid (exit 2); set
it on the test, spec, or config. assertion records no longer accept
`expected`, `actual`, or `description`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* JUnit cases are named <testId> › <contextId> with the spec ID as
classname, so CI test history restarts once; report-file notices print on stderr
and follow the log level; the Markdown and HTML verdicts count tests; a report
path you name is overwritten.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `doc-detective lsp` and `doc-detective runner` reject
the global flags --json, -q, -d, -l, --no-color, and --no-input.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* relative paths in the user config, DOC_DETECTIVE_CONFIG,
and DOC_DETECTIVE no longer resolve against the project config's folder,
and a relative apiKeyFile or apiTokenFile in a config file resolves
against that file's folder, not the current directory.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `--plain` with `--json`, `--output -`, or `--dry-run`
(or config `output: "-"` or `dryRun: true`) exits 2. `--output -` no
longer also writes a config `output` file.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.14](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.13...v5.0.0-v5-rc.14) (2026-11-10)


### Bug Fixes

* **runner:** turn automatic capture off in hosted runs ([1bca284](https://github.com/doc-detective/doc-detective/commit/1bca284fbaf60b57baff6584f1e6c1e25371dd40))

# [5.0.0-v5-rc.13](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.12...v5.0.0-v5-rc.13) (2026-11-10)


* feat(capture)!: hide environment variable values in browser screenshots and recordings ([2df0a78](https://github.com/doc-detective/doc-detective/commit/2df0a785305571b2158c34117d86be232f8ec563))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([6ce099c](https://github.com/doc-detective/doc-detective/commit/6ce099c08560d5266a08a19bc3a212e85ad773d9))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([4c7e409](https://github.com/doc-detective/doc-detective/commit/4c7e4091ed21cd700e31de9ab919e02ed7f6a6e8))
* feat(capture)!: hide environment variable values in browser screenshots and recordings ([d1d7c1c](https://github.com/doc-detective/doc-detective/commit/d1d7c1c68cf4a71bc3a57be04e6e43bb833131a6))
* feat(capture)!: take screenshots and recordings by default ([989e252](https://github.com/doc-detective/doc-detective/commit/989e2520142d1cc2fa5a0cf163c4a47719b01e1c))
* feat(capture)!: take screenshots and recordings by default ([d316ef7](https://github.com/doc-detective/doc-detective/commit/d316ef78dfbe257329ed1a7a12927efa7e7f1266))
* feat(capture)!: take screenshots and recordings by default ([58194e3](https://github.com/doc-detective/doc-detective/commit/58194e3c5ef65a79e081c469be2a1263279fa8e7))
* feat(capture)!: take screenshots and recordings by default ([9008fa8](https://github.com/doc-detective/doc-detective/commit/9008fa8fe7196f1c92a380a020951912c8bd27e1))
* feat(capture)!: take screenshots and recordings by default ([994af2e](https://github.com/doc-detective/doc-detective/commit/994af2eb4b0ebdc29a3de9555808228d906e2492))
* feat(capture)!: take screenshots and recordings by default ([467c484](https://github.com/doc-detective/doc-detective/commit/467c484179ba069eaca8adf51802b026c0ba69e8))
* feat(capture)!: take screenshots and recordings by default ([b3bf302](https://github.com/doc-detective/doc-detective/commit/b3bf302a1969da28db86d38bc3350da6d138f700))
* feat(capture)!: take screenshots and recordings by default ([1893311](https://github.com/doc-detective/doc-detective/commit/189331129c9cb416156a7fd96b1013ff8767191e))
* feat(output)!: mask environment variable values in saved step output ([21b0222](https://github.com/doc-detective/doc-detective/commit/21b02227e289ee0890bdf8735e1e3bfa3c3b9211))
* feat(output)!: mask environment variable values in saved step output ([692c836](https://github.com/doc-detective/doc-detective/commit/692c836f1c4789b2db7ed8d91a8d6280115633b8))
* feat(output)!: mask environment variable values in saved step output ([099d31c](https://github.com/doc-detective/doc-detective/commit/099d31c66ff169acc0946c327fcd2269b3a4da4a))
* feat(output)!: mask environment variable values in saved step output ([dcc86c1](https://github.com/doc-detective/doc-detective/commit/dcc86c10eeba3bd6919da189277a5966e88cb049))
* feat(record)!: record headless Chrome and use Chrome by default ([9f0b420](https://github.com/doc-detective/doc-detective/commit/9f0b420f718b6528663e59e8a9be0f3c4266295d))
* feat(report)!: report the automatic recording on its context ([5bf3083](https://github.com/doc-detective/doc-detective/commit/5bf3083c72edfd329a6774dec8f80edaf8263e7b))


### Bug Fixes

* **capture:** count authored steps named like the automatic recording ([d899e65](https://github.com/doc-detective/doc-detective/commit/d899e654cebd86e74f18d89d99d81df565722fe0))
* **capture:** count authored steps named like the automatic recording ([d15864b](https://github.com/doc-detective/doc-detective/commit/d15864ba8e803f778df774e886fe60d0a4990645))
* **capture:** count authored steps named like the automatic recording ([12066ef](https://github.com/doc-detective/doc-detective/commit/12066ef5466293b7a6fe9b2684e2d61bce4ac966))
* **capture:** count authored steps named like the automatic recording ([2241423](https://github.com/doc-detective/doc-detective/commit/22414239ffbc2f93e4887b22fca946105aad171e))
* **capture:** count authored steps named like the automatic recording ([3b7335b](https://github.com/doc-detective/doc-detective/commit/3b7335b7f7abe6d7e79cebc2381354e60c985860))
* **capture:** fail a screenshot closed when the page won't run the blur ([f017f12](https://github.com/doc-detective/doc-detective/commit/f017f12f09bd633fe3d2e3951280c067f12ccab4))
* **capture:** fail a screenshot closed when the page won't run the blur ([5b9b7ba](https://github.com/doc-detective/doc-detective/commit/5b9b7bad2ba2a3fe4c12eb78f1569893284cab7a))
* **capture:** fail a screenshot closed when the page won't run the blur ([cec890e](https://github.com/doc-detective/doc-detective/commit/cec890e739c7f5ae76173a0a218be398eccbd043))
* **cli:** clear the masking row's flag when each runTests call starts ([a6d4257](https://github.com/doc-detective/doc-detective/commit/a6d4257a2cadc904b78b352f5dd1f54396e9a4b7))
* **cli:** read the masking row's flag per run, and keep the capture defaults in the CLI reference ([779ee81](https://github.com/doc-detective/doc-detective/commit/779ee81184dc248557c7f48f20eeae1b5514160a))
* **cli:** warn on 4.x about 5.0's browser, capture, and masking defaults ([eb6626f](https://github.com/doc-detective/doc-detective/commit/eb6626f97192b000426af7e3d1d6f3644cce074f))
* **hints:** lead the gitignore hint with the outputDir you set ([5f641a9](https://github.com/doc-detective/doc-detective/commit/5f641a915e2b62610f3e2a7b0820bce1b378c057))
* **hints:** lead the gitignore hint with the outputDir you set ([2097431](https://github.com/doc-detective/doc-detective/commit/2097431200fe95d578dfb48e54d04ddefaf5657f))
* **hints:** lead the gitignore hint with the outputDir you set ([c936ce3](https://github.com/doc-detective/doc-detective/commit/c936ce3485075a1958c96e2b26ff1513bb717121))
* **hints:** lead the gitignore hint with the outputDir you set ([efec960](https://github.com/doc-detective/doc-detective/commit/efec960f185771db17a26bc1d30ea79b0f431017))
* **html:** find the automatic recording by the runner's markers ([6678beb](https://github.com/doc-detective/doc-detective/commit/6678bebcffbbbabdda612fc819bdcad19dab9421))
* **html:** find the automatic recording by the runner's markers ([2d56e84](https://github.com/doc-detective/doc-detective/commit/2d56e845a78aeb265a1a09aa1326ec7274aa632b))
* **html:** find the automatic recording by the runner's markers ([6d73b24](https://github.com/doc-detective/doc-detective/commit/6d73b2458e864939c6331dd2a6a78e939838ddbc))
* **html:** find the automatic recording by the runner's markers ([7cab448](https://github.com/doc-detective/doc-detective/commit/7cab4481f9f516000d15c1e283564dc71792f548))
* **html:** find the automatic recording by the runner's markers ([3f80194](https://github.com/doc-detective/doc-detective/commit/3f8019407a0f1bb2ecc5c1aeaee55b2c9c5ba56c))
* **html:** find the automatic recording by the runner's markers ([33e1de2](https://github.com/doc-detective/doc-detective/commit/33e1de23cb41e50cc34119138cf8af879d5707af))
* **html:** find the automatic recording by the runner's markers ([d4783ac](https://github.com/doc-detective/doc-detective/commit/d4783acb3006d960279247b14b588b77c0be5ce4))
* **html:** show a recording's badge when its result has no reason ([6eafefe](https://github.com/doc-detective/doc-detective/commit/6eafefe8e600dcfc3479d9c16ea8d5aeac46b463))
* **html:** style the automatic recording's label as a panel head ([1e93850](https://github.com/doc-detective/doc-detective/commit/1e93850c4b6549a7197de1837eef9dc5de59a92c))
* **openapi:** check the ref parser's http resolver before overriding it ([7452aca](https://github.com/doc-detective/doc-detective/commit/7452aca7e5504660151fdaba263970acba23f250))
* **record:** keep the viewport's size while Chrome records a tab ([55a9628](https://github.com/doc-detective/doc-detective/commit/55a9628b93bcac3e324c909324b49dfffaf1d5ad))
* **record:** name an empty chunk when saving a browser recording ([818f293](https://github.com/doc-detective/doc-detective/commit/818f2933c889bd90894884e3b7256ada005d2a19))
* **record:** point headless Chrome on ffmpeg at the browser engine ([3e9ac05](https://github.com/doc-detective/doc-detective/commit/3e9ac052c0cd0a4fc744493185a9d9b3e23c5831))
* **record:** start Xvfb on a free display ([f0e1379](https://github.com/doc-detective/doc-detective/commit/f0e13795bf138b243eac5a7064f8695905755107))
* **report:** don't let a worse recording result keep a milder one's description ([f1129cd](https://github.com/doc-detective/doc-detective/commit/f1129cd3ba8dbc47098063d1b69b36a850cbbab5))
* **screenshot:** resize to a reference during the default recording ([1c6179a](https://github.com/doc-detective/doc-detective/commit/1c6179ae3e8b8bc6a3e4589aa8a87eaf6f4ffacf))
* **screenshot:** resize to a reference during the default recording ([80509d6](https://github.com/doc-detective/doc-detective/commit/80509d60e5b87625fbd864c3459c94638c8d703b))


### Features

* **config:** accept publicVariables on config, specs, and tests ([77b21dc](https://github.com/doc-detective/doc-detective/commit/77b21dc07813e7cd656f960063c3eb5622abdef0))
* **html:** show automatic screenshots and recordings in the HTML report ([b33591f](https://github.com/doc-detective/doc-detective/commit/b33591f7b27087be6f3588be72e01f735b67a271))
* **html:** show automatic screenshots and recordings in the HTML report ([9e1db79](https://github.com/doc-detective/doc-detective/commit/9e1db79f857632a621ed46c256db0980de4d2f9d))
* **html:** show automatic screenshots and recordings in the HTML report ([4f797aa](https://github.com/doc-detective/doc-detective/commit/4f797aabb88866f21d1a6ee68396353685ebdc83))
* **html:** show automatic screenshots and recordings in the HTML report ([71d0561](https://github.com/doc-detective/doc-detective/commit/71d05616d2f47ce1c6c01b85eda8c20eabea1f19))
* **html:** show automatic screenshots and recordings in the HTML report ([437aa85](https://github.com/doc-detective/doc-detective/commit/437aa85bebcb9f6bf5c2a8b88dd83744dca55428))
* **html:** show automatic screenshots and recordings in the HTML report ([64f8a2f](https://github.com/doc-detective/doc-detective/commit/64f8a2fae74a64edf6fd757ca731a0f83e752a42))
* **html:** show automatic screenshots and recordings in the HTML report ([22d10e5](https://github.com/doc-detective/doc-detective/commit/22d10e52d584c49db21f00fc93cd751801b63592))
* **html:** show automatic screenshots and recordings in the HTML report ([9ba0165](https://github.com/doc-detective/doc-detective/commit/9ba01657403dcaa23a02be6a42c9385cba8dc0f0))
* **html:** show automatic screenshots and recordings in the HTML report ([43d3330](https://github.com/doc-detective/doc-detective/commit/43d33301ad500a6a4183e7343e1dbdabfae79a9f))
* **html:** show automatic screenshots and recordings in the HTML report ([b535f3c](https://github.com/doc-detective/doc-detective/commit/b535f3cd7065aff7258c174a9b99a4241bd12e49))


### Reverts

* **record:** leave the window alone while Chrome records a tab ([f5112c4](https://github.com/doc-detective/doc-detective/commit/f5112c4234118a8d47dd6eec6c30902e0cf1941c))


### BREAKING CHANGES

* a context's automatic recording is its `autoRecording` field,
not steps in `contexts[].steps`, so `~autorecord` and the runner's markers are
gone from the report. A passing recording no longer makes an all-SKIPPED context
PASS, so a run where every test is like that exits 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a context that names no browser uses Chrome before Firefox, and a record context with no browser now runs headless.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.12](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.11...v5.0.0-v5-rc.12) (2026-11-08)


* feat(capture)!: take screenshots and recordings by default ([77594b3](https://github.com/doc-detective/doc-detective/commit/77594b31dd4d886da63fb97e847ce7c899be05d0))
* feat(record)!: record headless Chrome and use Chrome by default ([eee1a23](https://github.com/doc-detective/doc-detective/commit/eee1a23b784a06076ebc00183cb588ac65b6021c))


### Bug Fixes

* **capture:** count authored steps named like the automatic recording ([c0f7bc9](https://github.com/doc-detective/doc-detective/commit/c0f7bc96ca7ba08d8df6c9b74ab2ac0024c30618))
* **hints:** lead the gitignore hint with the outputDir you set ([ee2bde7](https://github.com/doc-detective/doc-detective/commit/ee2bde754419b5ffea735d1694cbd5804c6cf78e))
* **html:** find the automatic recording by the runner's markers ([ca0cdbf](https://github.com/doc-detective/doc-detective/commit/ca0cdbfa91e79e066a4f626eb7f8e9c425df92e7))
* **html:** style the automatic recording's label as a panel head ([aba3e2f](https://github.com/doc-detective/doc-detective/commit/aba3e2f5e77e6887092164cf5cead4edb4745868))
* **record:** keep the viewport's size while Chrome records a tab ([20a348d](https://github.com/doc-detective/doc-detective/commit/20a348d1dc29034847dfc8a0ce26e99e2e4c8af1))
* **record:** name an empty chunk when saving a browser recording ([39e6771](https://github.com/doc-detective/doc-detective/commit/39e6771832aa1c77a60b8c0b7316630efa1e06dc))
* **record:** point headless Chrome on ffmpeg at the browser engine ([7078851](https://github.com/doc-detective/doc-detective/commit/7078851498670c82681929b8923f27432ade93a5))
* **record:** start Xvfb on a free display ([a9eaf10](https://github.com/doc-detective/doc-detective/commit/a9eaf100d6bf2f685403cb0174921032e44ca824))
* **screenshot:** resize to a reference during the default recording ([a45ea4b](https://github.com/doc-detective/doc-detective/commit/a45ea4bd9fd73adf7a7fcdbb9abb0f210f9c940c))


### Features

* **html:** show automatic screenshots and recordings in the HTML report ([0b56afa](https://github.com/doc-detective/doc-detective/commit/0b56afae85961e46ef5d3555521959d2a939b5ef))


### Reverts

* **record:** leave the window alone while Chrome records a tab ([adfdc00](https://github.com/doc-detective/doc-detective/commit/adfdc005b97025d0876e0cb0be59c231e5d5fac4))


### BREAKING CHANGES

* autoScreenshot (now after every browser, app, and device step) and autoRecord are on unless set to false; autoRecord runs headless Firefox headed when the host can capture it; the runFolder reporter runs whenever either is on; a host that can't record skips recordings instead of failing them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a context that names no browser uses Chrome before Firefox, and a record context with no browser now runs headless.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.11](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.10...v5.0.0-v5-rc.11) (2026-11-08)


* feat(capture)!: hide environment variable values in browser screenshots and recordings ([f2a0dc9](https://github.com/doc-detective/doc-detective/commit/f2a0dc967f3ff695f654fd908d9bbc1ff511b493))
* feat(output)!: mask environment variable values in logs, reports, and results ([8c10dae](https://github.com/doc-detective/doc-detective/commit/8c10daead5c4f7b6757e882feec9e407c1f1056c))
* feat(output)!: mask environment variable values in saved step output ([88d43db](https://github.com/doc-detective/doc-detective/commit/88d43dba8109b6d88e1f3f8c2c5cf95b949e3327))


### Bug Fixes

* **capture:** fail a screenshot closed when the page won't run the blur ([5a2f72f](https://github.com/doc-detective/doc-detective/commit/5a2f72fad144b715b6dad42ba8200767cb9d2b4c))
* **cli:** answer help and version despite conflicting local-URL switches ([bce1cb6](https://github.com/doc-detective/doc-detective/commit/bce1cb6fa5b627448be5581f7ee46ef6e1726e2f))
* **cli:** don't suggest --no-exit-on-fail to an --exit-on-fail user on an empty run ([8fa3c82](https://github.com/doc-detective/doc-detective/commit/8fa3c823d14cf390a02ba6f687e79d4972e379eb))
* **cli:** don't warn in hosted runner logs, and list --silent for status ([d02051b](https://github.com/doc-detective/doc-detective/commit/d02051b7d24b2d43d336a40f9526ea62393c59f7))
* **cli:** lead the --output folder warning with what to do ([c751bac](https://github.com/doc-detective/doc-detective/commit/c751bac7439c746622987337244894d3bf8d2bd3))
* **cli:** print unknown for --version when the version can't be found ([b221fce](https://github.com/doc-detective/doc-detective/commit/b221fce2c0e585fd05eadd8a7749ab0089214854))
* **cli:** read a v-prefixed major in the self-update check, and fail closed ([b957193](https://github.com/doc-detective/doc-detective/commit/b9571935e5a64359ad3e383aabb052532d547368))
* **cli:** read install --silent from raw arguments, and type removed bin names ([31dcadf](https://github.com/doc-detective/doc-detective/commit/31dcadf909b776fa81c68d1ad1f4fc585c068063))
* **cli:** refuse conflicting local-URL switches for every command ([90984ec](https://github.com/doc-detective/doc-detective/commit/90984ecb914d51c6e0f8128b1b9186bd12476794))
* **cli:** send self-update warnings to stderr by default ([da5fa6a](https://github.com/doc-detective/doc-detective/commit/da5fa6aa60d1b5471ff37df09c6eb254ec4ca23f))
* **cli:** show the new-major notice at warning level, and clarify two upgrade warnings ([4d193cb](https://github.com/doc-detective/doc-detective/commit/4d193cb16f204dbb8474c537ab7a8e2164510c6c))
* **cli:** warn on stderr about what 5.0 changes or removes ([50fc518](https://github.com/doc-detective/doc-detective/commit/50fc5186c4743a7daff8859d445bfb853b32bb7e))
* **config:** accept every Node os.arch() value for environment.arch ([3738423](https://github.com/doc-detective/doc-detective/commit/3738423edfeb282f32ceff51787759814d7fc60b))
* **config:** use Node's os.arch() values for environment.arch ([a0dd40d](https://github.com/doc-detective/doc-detective/commit/a0dd40dfab045df8cbc61f9c64e7214e9701be21))
* **core:** end readFile's warning at one period when the cause is empty ([466ee02](https://github.com/doc-detective/doc-detective/commit/466ee02eb0ca8d644296f16fc71993e0c3c7eb4e))
* **core:** end readFile's warnings with a period ([934ac14](https://github.com/doc-detective/doc-detective/commit/934ac1463619c47d9c68805f38ee6e48d585c4bb))
* **core:** give readFile's warnings one form, "Couldn't read <x>: <reason>." ([deb0896](https://github.com/doc-detective/doc-detective/commit/deb08969c7540c478cdbe748fc6ad5ca28fdaa31))
* **core:** look a guarded hop's host up once per hop ([f3066f3](https://github.com/doc-detective/doc-detective/commit/f3066f3b0ced7f07556ab15740005ec992c3c253))
* **core:** mark guard refusals with UrlGuardError ([fae7ecf](https://github.com/doc-detective/doc-detective/commit/fae7ecfda4706eca4fa7c821dac8d8afe7f315d1))
* **core:** print readFile warnings through log() ([6ba2b7a](https://github.com/doc-detective/doc-detective/commit/6ba2b7a6edcaeada7d8a0cc4a25439142eaafe23))
* **core:** read a remote file's extension from its URL path, not its query ([2bb7709](https://github.com/doc-detective/doc-detective/commit/2bb7709f8fb2d57810da8487fee54c6818d8b278))
* **core:** report conflicting local-URL switches as is on screenshot steps ([7dcabae](https://github.com/doc-detective/doc-detective/commit/7dcabae1f222b0574102211505374566e0342c04))
* **core:** report the redirect limit before a missing Location header ([a54f2cd](https://github.com/doc-detective/doc-detective/commit/a54f2cd03012c25e1ef18acad855c031b9d314a6))
* **core:** treat a blank error message as no cause in readFile warnings ([6309375](https://github.com/doc-detective/doc-detective/commit/63093756551dc4f95e8f299bfe933ee866275bb7))
* **docs:** add a preview page for the 5.0 upgrade ([83a2c5b](https://github.com/doc-detective/doc-detective/commit/83a2c5bdddeb8cecf26d331867cd1e10d51894be))
* handle an unknown own version in the update check and verified-by ([b194859](https://github.com/doc-detective/doc-detective/commit/b194859489a67a6848d7e56ec1df762500ac5e18))
* **heretto:** upload only when an integration sets uploadOnChange to true ([0c051db](https://github.com/doc-detective/doc-detective/commit/0c051db53d7a64b75a815ee39a1136e766e0a285))
* **heretto:** word the upload skip reason like other skips ([1a6d0cb](https://github.com/doc-detective/doc-detective/commit/1a6d0cb25a343a8986157af14b7e55356cce9b13))
* **hints:** point the addConfigFile $schema at this repo's config schema ([39ad66e](https://github.com/doc-detective/doc-detective/commit/39ad66ed50f7a8fae87e004e286139430c8b0950))
* **httpRequest:** accept a single integer for statusCodes ([f180d03](https://github.com/doc-detective/doc-detective/commit/f180d03266d96f9f261a407bbc62884dfc7fbc16))
* **integrations:** keep details in uploadResults when the upload throws ([3dbcd2d](https://github.com/doc-detective/doc-detective/commit/3dbcd2df0dcfc702eafc38cac0a20cfaa6d96fc7))
* **integrations:** log the uploadOnChange skip with its Skipped reason ([4b31662](https://github.com/doc-detective/doc-detective/commit/4b3166247e83b6c08680ac3b4c500217d3d34a16))
* **integrations:** start uploads when any integration sets uploadOnChange ([f5d287a](https://github.com/doc-detective/doc-detective/commit/f5d287a39c50bad1f37b44a177b921cd29bfe6df))
* **integrations:** word the upload skip warnings in the message style ([6a45f7c](https://github.com/doc-detective/doc-detective/commit/6a45f7c2335ba2f555214bfb8cfe678b7660f67a))
* **openapi:** fail a missing description with one message naming the cause ([786c1d1](https://github.com/doc-detective/doc-detective/commit/786c1d1d674c4e8ca54123880d9930615f50ebf0))
* **openapi:** fail an invalid description with one message naming the parse error ([cab81e9](https://github.com/doc-detective/doc-detective/commit/cab81e9389d4cd4c18aafc92a5bfa37e64af331e))
* **openapi:** make $ref refusals UrlGuardErrors ([ed65056](https://github.com/doc-detective/doc-detective/commit/ed65056f8dd71ed10eff6eac810fead5cdb23a18))
* **openapi:** name a description that can't be read ([50ddb8c](https://github.com/doc-detective/doc-detective/commit/50ddb8cc5df1b0265d8df13ae8188b84f3b13cfd))
* **openapi:** name a redirected document by the URL that was given ([c80a637](https://github.com/doc-detective/doc-detective/commit/c80a637626f182f583ed0efd0ebc10373594f16b))
* **openapi:** name the $ref and document when its host doesn't resolve ([1554810](https://github.com/doc-detective/doc-detective/commit/155481090d8d63bfe2caf5617a2bcfda2661fc7d))
* **openapi:** name the address in connect-time $ref refusals ([d652c66](https://github.com/doc-detective/doc-detective/commit/d652c661f9b33472e9ae6481b82c33593a9ec7e0))
* **openapi:** name the address in pre-connect $ref refusals ([ea74889](https://github.com/doc-detective/doc-detective/commit/ea748899919e4b32dd15072d94611ff4558d4a00))
* **openapi:** redact local-file $refs in refusals and type getGuarded options ([a6e2fbc](https://github.com/doc-detective/doc-detective/commit/a6e2fbc6f80cbc8af955c7eb332dd44dd85898be))
* **openapi:** refuse a description that isn't an object ([793c540](https://github.com/doc-detective/doc-detective/commit/793c540f50b23e4c73848d978c31b5f10ada0281))
* **openapi:** reject an array description as not an object ([a230bd7](https://github.com/doc-detective/doc-detective/commit/a230bd7d4a8d9086e4a2ea51e34d338c7b1982c8))
* **openapi:** stop the spurious JSON parse warning on remote .json roots ([19f5c67](https://github.com/doc-detective/doc-detective/commit/19f5c678f49dc665b93f7c2e383d9885098e261b))
* **openapi:** word a $ref's refused redirect as a $ref refusal ([a8a3c3c](https://github.com/doc-detective/doc-detective/commit/a8a3c3c633621bab8b06295eb3cbc7e63a99a8ee))
* **output:** mask the URL encoding that also escapes ~, and document masking's edges ([3ef6585](https://github.com/doc-detective/doc-detective/commit/3ef6585bed84b068c618f2c499e9b33dcf9ca0f5))
* **output:** name every variable that shares a masked value ([c9236f5](https://github.com/doc-detective/doc-detective/commit/c9236f57578b63fcb520bb9030ac68d6c8bcd79c))
* **output:** start each run with no noted references, and keep Basic auth's mask on the secret ([ed86c07](https://github.com/doc-detective/doc-detective/commit/ed86c071718c845cd243a03c8d242cf0cf0bea52))
* **release:** accept any case of ALLOW_MAJOR_RELEASE, and fail on missing arguments ([b4ae936](https://github.com/doc-detective/doc-detective/commit/b4ae936bd33932073a4495ef4dfa8d4d804e4c0c))
* **schemas:** accept any $schema URL on spec, test, step, context, and config ([ffffc7e](https://github.com/doc-detective/doc-detective/commit/ffffc7ead1dab2b08dadf115665914285e3ef492))
* **security:** allow local URLs by default and block public-to-private hops ([ff35aa1](https://github.com/doc-detective/doc-detective/commit/ff35aa1d5a487fa46e5bc4d691e27c092ed91477))
* **security:** block private $refs reached through a public document ([dfa0e5c](https://github.com/doc-detective/doc-detective/commit/dfa0e5c147c2ff0395e5784b04e137adcb6e13d2))
* **security:** classify 6to4, IPv4-translated, and site-local IPv6 ([606019c](https://github.com/doc-detective/doc-detective/commit/606019c97bb15a73b688d99a35dc2dbea44f6c02))
* **security:** classify all embedded-IPv4 and link-local IPv6 forms ([523d010](https://github.com/doc-detective/doc-detective/commit/523d010c91ffe2f03a94afac3f4548e1da287194))
* **security:** don't refuse a private proxy at connect time ([ae49bef](https://github.com/doc-detective/doc-detective/commit/ae49bef802f386d79b5513b0aa8553aabfc8aeb1))
* **security:** fail closed on OpenAPI $refs once a public document is read ([7758eb5](https://github.com/doc-detective/doc-detective/commit/7758eb521e2b9126c38b15104683204dddcff32e))
* **security:** guard the OpenAPI root fetch and classify every hop ([f9a0bab](https://github.com/doc-detective/doc-detective/commit/f9a0bab2499597430c826adc91c886fdc3f635cb))
* **security:** refuse local file $refs from a public OpenAPI document ([88541c0](https://github.com/doc-detective/doc-detective/commit/88541c08aa045215ce9fe9b6f7e8ff3469568ecd))
* **security:** refuse private addresses at connect time on guarded hops ([39411e9](https://github.com/doc-detective/doc-detective/commit/39411e952036aeaea9a2ff76f66af6489819686b))
* **security:** refuse redirects to non-HTTP schemes, fix path-ref tests on POSIX ([611d308](https://github.com/doc-detective/doc-detective/commit/611d3083939ef5d59875a2cf7616039be9b9a420))
* **security:** stop double-prefixing guard messages on screenshot steps ([b7e9429](https://github.com/doc-detective/doc-detective/commit/b7e942999656f342552c55166d8079fd2302eeb6))
* **telemetry:** replace every space in flattened summary keys ([607b135](https://github.com/doc-detective/doc-detective/commit/607b135c2af4e0b2329b6978d930e7e8c3a94af8))
* **telemetry:** send core_version as unknown when its own version can't be read ([67f4557](https://github.com/doc-detective/doc-detective/commit/67f455729b3fbeed22d76e7e1b1ccf1f1498f340))
* **update:** keep auto-update within the current major ([8499e33](https://github.com/doc-detective/doc-detective/commit/8499e33fa3d0932b62a9e8ea6c84cd319de24f0e))
* **upgrade:** document per-process dedupe, and tidy two rows ([29b78b0](https://github.com/doc-detective/doc-detective/commit/29b78b09ebdcd0ba2bc8bfc747bedbdef4938868))
* **upgrade:** keep spec checks from failing runs, and tighten their messages ([1f0dbd3](https://github.com/doc-detective/doc-detective/commit/1f0dbd3a3d7755a601415cd3ab81eff7bf72d261))
* **upgrade:** paste-ready --test and --spec fix, and no checkLink timeout row ([8144365](https://github.com/doc-detective/doc-detective/commit/81443657076b356c989988fe8f7fed26346eeb71))
* **upgrade:** skip the official images and drop the beforeAny row ([4ca62d7](https://github.com/doc-detective/doc-detective/commit/4ca62d7ca19bf218c3fd78e4bdae212d61276fc7))
* **upgrade:** tell boolean-click users they can drop the step ([6173a84](https://github.com/doc-detective/doc-detective/commit/6173a84d7f9d559266ae17d235584fe3f05ac2ba))
* **upgrade:** warn 4.x users about more 5.0 changes ([ec7bf3b](https://github.com/doc-detective/doc-detective/commit/ec7bf3bc6b645ab6c74fe6f0eb815b6f6609d8a5))
* **upgrade:** warn on a repeated flag only with two or more values ([a0342d4](https://github.com/doc-detective/doc-detective/commit/a0342d49e59aadd7e05b577d7efcc49aa3f5874d))
* **upgrade:** warn on an empty DOC_DETECTIVE_AUTOINSTALL ([59b9955](https://github.com/doc-detective/doc-detective/commit/59b99551ddcbef46e84531e8985888668b635b8a))


### BREAKING CHANGES

* a field that receives a typed secret shows dots, and browser screenshots blur elements that show a secret, so reference images that showed one will differ.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* files a step saves through path hold ***NAME*** in place of secret values.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* values of environment variables a run uses appear as ***NAME*** in logs, reports, and results. List variables that aren't secret in publicVariables on the config, a spec, or a test.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.10](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.9...v5.0.0-v5-rc.10) (2026-11-08)


* docs(browser)!: document the narrowed find.click object ([a2dfc63](https://github.com/doc-detective/doc-detective/commit/a2dfc637f4ba376ff5a997ea3dea0ea1e38a7378)), closes [#816](https://github.com/doc-detective/doc-detective/issues/816)
* feat(browser)!: normalize browser steps in validate() and tighten click ([979fd2b](https://github.com/doc-detective/doc-detective/commit/979fd2b6361f11c6344f1b189a3b1553f49adf59)), closes [#816](https://github.com/doc-detective/doc-detective/issues/816)
* feat(capture)!: normalize capture steps and default their paths under outputDir ([4f69d7e](https://github.com/doc-detective/doc-detective/commit/4f69d7e3f8492d695b9696365af8f2bd8b6fcd62))
* feat(cli)!: one error format for config and spec schema errors ([424f00e](https://github.com/doc-detective/doc-detective/commit/424f00ea583b1c3895ee6b4a88b037cedaea861a))
* feat(cli)!: one separator per list flag, and a quieter JS API ([32a3fdc](https://github.com/doc-detective/doc-detective/commit/32a3fdc8a32c45c70923542842c20962440dce09))
* feat(common)!: return the effective step from validate() ([928fe0c](https://github.com/doc-detective/doc-detective/commit/928fe0cee2bf53be17ff4b0a485bada915d6cca5))
* feat(config)!: rename beforeAny to beforeAll ([583144f](https://github.com/doc-detective/doc-detective/commit/583144f3ca850eabd0e7d6d8ed71ed1db4f6bcc8))
* feat(http)!: normalize navigation and HTTP steps in validate() ([872167d](https://github.com/doc-detective/doc-detective/commit/872167db4eba0c8a631f46df28ad2b9619be3bd4))
* feat(process)!: normalize process and surface steps in validate() ([260b5d6](https://github.com/doc-detective/doc-detective/commit/260b5d67f44d1174e15ff6a80e63eab2fe6d711e))
* feat(process)!: start every timeout at 1 ([042fced](https://github.com/doc-detective/doc-detective/commit/042fced7d35f36b974968b257b6eca6cde270699))
* feat(routing)!: reject routing actions the runner can't perform at that scope ([d3e338e](https://github.com/doc-detective/doc-detective/commit/d3e338e668e21b1ad4105c31d687c34e3531167b))
* feat(schemas)!: reject retry in a step's onSkip, and beforeAll with beforeAny ([edf61f0](https://github.com/doc-detective/doc-detective/commit/edf61f02d2e215aeefc713234d137d9649fdad4f))
* feat(schemas)!: require goTo and httpRequest timeouts of at least 1 ms ([6c02507](https://github.com/doc-detective/doc-detective/commit/6c0250758d312906ea4d3dc71152986f266d002f))
* fix(cli)!: an empty reporters list means none, and one --agent list in postinstall ([1fa04fd](https://github.com/doc-detective/doc-detective/commit/1fa04fd0e7a47598a2e56420efb80486fa65005b))
* fix(config)!: one config env var and one precedence order ([5293a74](https://github.com/doc-detective/doc-detective/commit/5293a748f9ad1bab89b8f7ede99de2569aae1749))
* fix(config)!: resolve paths per source, and keep the run's cache in process ([77109ab](https://github.com/doc-detective/doc-detective/commit/77109ab25fdb6bddc696c66f368f93f75b27ebe6))
* fix(schemas)!: accept only cookie strings with a valid object form ([90683d0](https://github.com/doc-detective/doc-detective/commit/90683d062f0687b4b461ce8e2f7b5d9bc9d3bef0))
* fix(schemas)!: reject empty cookie paths and protocol-relative URLs ([6f43846](https://github.com/doc-detective/doc-detective/commit/6f43846832d0969de22d9723c121da81c6fa41bf))


### Bug Fixes

* **agents:** honor bestEffort when the marketplace re-add's spawn throws ([0f51d05](https://github.com/doc-detective/doc-detective/commit/0f51d05ec746f154ff49c026415c6730d4a9ceea))
* **agents:** install agent-tools from its feat/v5-rc branch until CLI 5 GA ([368f286](https://github.com/doc-detective/doc-detective/commit/368f2861be17a86079e964dae3c8dfe2992e7327))
* **agents:** pin Claude Code and Copilot CLI marketplaces to the agent-tools ref ([d42e33b](https://github.com/doc-detective/doc-detective/commit/d42e33b6ff586fec94779ea4bbf577915e0730c2))
* **api:** deep-merge the caller config over pre-resolved tests' config ([9df615f](https://github.com/doc-detective/doc-detective/commit/9df615f0ee7963e87b332063879ed50047020a37))
* **capture:** keep the authored capture object unchanged in its normalizer ([a3e9798](https://github.com/doc-detective/doc-detective/commit/a3e979866731e592fa96edff683518b1790799bb))
* **capture:** place capture paths in the runner, so reports show them absolute ([1319fb0](https://github.com/doc-detective/doc-detective/commit/1319fb0839c8fb8a8cf86f3fa27f57203c97317f))
* **capture:** wait for a variable in a capture's path or directory ([7b7eff7](https://github.com/doc-detective/doc-detective/commit/7b7eff7fa01430b49e1ee29af8fc57c8fc10f2af))
* **checkLink:** redact the URL in network error messages ([f5cf1b6](https://github.com/doc-detective/doc-detective/commit/f5cf1b6d10a1a4f60ffd41e3f6c6af3e3ca517de))
* **click:** fail a boolean click with a hint to quote it ([83dabd7](https://github.com/doc-detective/doc-detective/commit/83dabd7225319103844e05344a4480915193874a))
* **click:** fail a boolean click with a hint to quote it ([1e5f270](https://github.com/doc-detective/doc-detective/commit/1e5f270a197462cd2db5bf949b853b9790ffe57e))
* **cli:** cut a long value on its encoded text, and guard unknown fileTypes ([f28c575](https://github.com/doc-detective/doc-detective/commit/f28c57582c603af39f23d0816e2ff4c1f3323b94))
* **cli:** deep-merge DOC_DETECTIVE_CONFIG into resolved tests' config ([3c3dcd0](https://github.com/doc-detective/doc-detective/commit/3c3dcd098f0986ba0e7fe48bdcd43074f999a045))
* **cli:** follow patternProperties to suggest keys, and keep raw reasons bare ([edd5820](https://github.com/doc-detective/doc-detective/commit/edd5820145a2508807dd62b153c95d88a73cc5e1))
* **cli:** format DOC_DETECTIVE_API resolved-test errors like the rest ([627937d](https://github.com/doc-detective/doc-detective/commit/627937d97c9ed1d32805e2ea0df59269177952a7))
* **cli:** give the reason for every spec skipped after detection ([6a0dd07](https://github.com/doc-detective/doc-detective/commit/6a0dd0778bc48dc64ec79be1af8adb391d7b5a00))
* **cli:** keep a cut string's quotes, and log raw config errors at debug ([2a673f0](https://github.com/doc-detective/doc-detective/commit/2a673f036993337b50cb119832a9373676bbde4c))
* **cli:** keep required keys beside deeper errors, and raw errors for -d ([1cdf4a1](https://github.com/doc-detective/doc-detective/commit/1cdf4a15c54083bc2da0ec2a1f2b360a2030b7d1))
* **cli:** keep version metadata when its own package.json is partial ([b99eebd](https://github.com/doc-detective/doc-detective/commit/b99eebd0c82638f284fe5e09797b702fcc1cf405))
* **cli:** log the raw schema errors of a merged spec at debug only ([a7fe536](https://github.com/doc-detective/doc-detective/commit/a7fe536be99e983a9c1aeeb6e914ca8ddb218e1f))
* **cli:** name each key DOC_DETECTIVE_API is missing ([31b7bac](https://github.com/doc-detective/doc-detective/commit/31b7bac49715635c5eba31a6b1bc06c93781822e))
* **cli:** name keys that can't be combined, not false schemas ([84d6fe2](https://github.com/doc-detective/doc-detective/commit/84d6fe2d93d9987903e93e5b2f141ec8d88311e0))
* **cli:** name the bad item in a list option's choices error ([83b7999](https://github.com/doc-detective/doc-detective/commit/83b79994be63d0c704406ae4aa2eaf29de64ddfb))
* **cli:** name the keyword when a schema error has no message ([d18206d](https://github.com/doc-detective/doc-detective/commit/d18206df6b36793e8f8ae201a7e645adfa2f49e5))
* **cli:** never print an empty schema-error summary ([307a16c](https://github.com/doc-detective/doc-detective/commit/307a16c621a4b753ae8db180fd8eb8ca3f39583e))
* **cli:** never throw on a bad pattern, and name an unshowable object ([d99efb7](https://github.com/doc-detective/doc-detective/commit/d99efb747917ddb782e41d69d78a03fc85d39325))
* **cli:** print unknown for --version when the version can't be found ([087558e](https://github.com/doc-detective/doc-detective/commit/087558ee3bad74599b5d6ed4861d51580ca4da5a))
* **cli:** put the variable name in backticks in the boolean warning ([1424e03](https://github.com/doc-detective/doc-detective/commit/1424e03e37b88a60c6e33385c8a96c40fd8074f6))
* **cli:** read cacheDir from the --config file in install ([f026f40](https://github.com/doc-detective/doc-detective/commit/f026f40a6763674f65c23407dae575a91c6c0403))
* **cli:** shorten invalid-step names, and redact a remote config URL ([63f6d6d](https://github.com/doc-detective/doc-detective/commit/63f6d6d476badd7e7e40cb76974f32d36493fdf4))
* **cli:** show a function or bigint in a schema error without throwing ([5db6b19](https://github.com/doc-detective/doc-detective/commit/5db6b191a9e11c061070ea7204b28d9e72ffe403))
* **cli:** suggest keys from if-then branches, and say "must be" for one value ([4a76935](https://github.com/doc-detective/doc-detective/commit/4a76935fdec1f65f5a91a21e2df9729e0cac7659))
* **cli:** word a messageless not error, and type the log bridges ([1e627ae](https://github.com/doc-detective/doc-detective/commit/1e627ae13859c736f27a00289201194c6f1decf4))
* **common:** copy a closeSurface list in its normalizer ([d0aa354](https://github.com/doc-detective/doc-detective/commit/d0aa354280ffce6f4792a6ab4a070b57282614b9))
* **common:** copy a type key list in its normalizer ([006e852](https://github.com/doc-detective/doc-detective/commit/006e8527d2b0e48d37f6fa661837ebf327882674))
* **common:** copy stopRecord's object form in its normalizer ([fbe9583](https://github.com/doc-detective/doc-detective/commit/fbe958345cb8ee7ef133a17718cacfa0da830779))
* **common:** deep-copy closeSurface's references ([d041868](https://github.com/doc-detective/doc-detective/commit/d041868d14444d7bbce554d26e45299a2838207b))
* **common:** don't read a null find.click as a left click ([38c7192](https://github.com/doc-detective/doc-detective/commit/38c71920bcbcced8d6a20c1416c00adf2c3daa4d))
* **common:** fill a background tty's size in the effective step ([548e67c](https://github.com/doc-detective/doc-detective/commit/548e67c9b746f11f62ce58e3fdab444a7575b0ac)), closes [#846](https://github.com/doc-detective/doc-detective/issues/846)
* **common:** guard the startSurface normalizer against a missing descriptor schema ([db7a438](https://github.com/doc-detective/doc-detective/commit/db7a43827c5e7b278669d4ab7598f99b0f43eb41))
* **common:** keep a whole variable where a list goes until substitution ([b55bfc7](https://github.com/doc-detective/doc-detective/commit/b55bfc72a78f531798133d6f57643a361ed7e7b5))
* **common:** keep the startSurface normalizer loadable without its schema components ([eccce03](https://github.com/doc-detective/doc-detective/commit/eccce03c3bba84be85c714c973096e7a3338bf7a))
* **common:** keep v2 upgrades authored and place normalize errors ([fc089fa](https://github.com/doc-detective/doc-detective/commit/fc089fa8c745a82b614552cca9ad47af17d18f33))
* **common:** leave a startSurface descriptor of no known kind as it is ([588c8f5](https://github.com/doc-detective/doc-detective/commit/588c8f52cffe3f27c36f903b162906849b8046e9))
* **common:** leave whole-variable action values as authored ([b6f50f9](https://github.com/doc-detective/doc-detective/commit/b6f50f932ddf96bef269f9dfa7caf97b8d88aaa2))
* **common:** list a dragAndDrop locator's elementClass ([133a3be](https://github.com/doc-detective/doc-detective/commit/133a3bec4c488afac7d322e59c16044c420f3b06))
* **common:** make every normalizer pure ([4535d21](https://github.com/doc-detective/doc-detective/commit/4535d219bbccb1be166a9bd77237dadc0b8f237f))
* **common:** name a missing schema in applyDefaults, and skip nested if defaults ([35efdbb](https://github.com/doc-detective/doc-detective/commit/35efdbbe3a75d8b2671146225c90fd91937e07d5))
* **common:** skip defaults in a nested object with a oneOf, as with an anyOf ([b4156ba](https://github.com/doc-detective/doc-detective/commit/b4156ba9694b39124a7a439b0310064a379438cf))
* **config:** drop a null beforeAny, so it can't meet a beforeAll ([d734427](https://github.com/doc-detective/doc-detective/commit/d73442718d716e6e0331ac0f1efe78720160e968))
* **config:** drop env warnings an earlier run queued and never sent ([677a314](https://github.com/doc-detective/doc-detective/commit/677a3142ba687db53abc13e64656cbf0cac08953))
* **config:** fail on both debug names only when one is on, and warn in postinstall ([28122d4](https://github.com/doc-detective/doc-detective/commit/28122d4fbd3027b73e6bd7223b06e90f55a69d3a))
* **config:** give DOC_DETECTIVE_CONFIG the both-set error a file gets ([5169a45](https://github.com/doc-detective/doc-detective/commit/5169a451f3ca5998073fc47965e58d6f1270d30e))
* **config:** let the merged logLevel decide the beforeAny warning ([3fc6ea2](https://github.com/doc-detective/doc-detective/commit/3fc6ea23933c5828f9ddd0026bc2e410dfc6dc58))
* **config:** log DOC_DETECTIVE_CONFIG as validated, with beforeAny renamed ([77dc1d7](https://github.com/doc-detective/doc-detective/commit/77dc1d79dcef7cb885229867472800771aa8eb3a))
* **config:** merge a v2 config source in its v3 form ([7fd7f07](https://github.com/doc-detective/doc-detective/commit/7fd7f07176b8a5411d222fb912c722fade743a91))
* **config:** rename beforeAny in each config source before merging ([5c4f0b0](https://github.com/doc-detective/doc-detective/commit/5c4f0b01f0661237df40dfaae60a6646ed7c0fb7))
* **config:** say which debug variable is on when both names are set ([2ac7e66](https://github.com/doc-detective/doc-detective/commit/2ac7e66cb7ae3762e4529a364e5a8f163b746a9e))
* **config:** treat a null beforeAll as absent when renaming beforeAny ([6d1d123](https://github.com/doc-detective/doc-detective/commit/6d1d123b9407bb7000339406d6ad315eac17ef64))
* **config:** treat a null beforeAny as absent ([d4a5555](https://github.com/doc-detective/doc-detective/commit/d4a5555af6d132dde9081797145bf24620053817))
* **config:** treat a null beforeAny in DOC_DETECTIVE_CONFIG as absent ([79712b2](https://github.com/doc-detective/doc-detective/commit/79712b24d3470fc6c05a9bc9ce07eec7c541c56f)), closes [#829](https://github.com/doc-detective/doc-detective/issues/829)
* **core:** normalize whole-variable actions after substitution ([1dc01e6](https://github.com/doc-detective/doc-detective/commit/1dc01e6cb958160dd4876b09c960b989028a556c))
* **core:** resolve against a folder with a dot in its name before it exists ([cb2b5e8](https://github.com/doc-detective/doc-detective/commit/cb2b5e8122468c8521e33a74b2e2fda7069ed98a))
* find the package root from the CommonJS build ([fc13ba3](https://github.com/doc-detective/doc-detective/commit/fc13ba3eeb40769a45d93dfd5d03037966902c7c)), closes [#820](https://github.com/doc-detective/doc-detective/issues/820)
* handle an unknown own version in the update check and verified-by ([388eaaf](https://github.com/doc-detective/doc-detective/commit/388eaaf7f7e102246358c973a9257b173fde25e2))
* **http:** default validateAgainstSchema after the openApi merge ([61f5dbf](https://github.com/doc-detective/doc-detective/commit/61f5dbf4423ee815124041027f808cbf19c8e8de))
* **http:** leave an httpRequest's request and response data unresolved ([39a8002](https://github.com/doc-detective/doc-detective/commit/39a800293f0af040b2d6b616e9b2205ec557061d))
* **pty:** find the probe worker from the CommonJS build ([0ada54b](https://github.com/doc-detective/doc-detective/commit/0ada54b93dbe51c694554f0854faaaf87ca0103f)), closes [#501](https://github.com/doc-detective/doc-detective/issues/501)
* **reporters:** uppercase the HTTP method in HTML report labels ([5845fdf](https://github.com/doc-detective/doc-detective/commit/5845fdfc166a88ea6670970067c093e413e81cdd))
* **report:** keep authored and odd values out of run metadata ([7a13d04](https://github.com/doc-detective/doc-detective/commit/7a13d04d417e4c59741766ed32ba52e1a7853972))
* **report:** leave docDetectiveVersion out when the version is unknown ([58fdb14](https://github.com/doc-detective/doc-detective/commit/58fdb14ed376f43a9a26a35cebf759dbe0f78c97))
* **runShell:** name a missing package root in the PTY probe ([9d727c9](https://github.com/doc-detective/doc-detective/commit/9d727c9f6f610317542967a70f445356826ea247))
* **runtime:** read the debug flag when logging, not at import ([8232d86](https://github.com/doc-detective/doc-detective/commit/8232d861a34cb1bb82309183b7e1a298e7e4bd0d))
* **runtime:** remember when the package root isn't found ([2101174](https://github.com/doc-detective/doc-detective/commit/210117455c6943bf736fcba99a51accc806321b1))
* **schemas:** allow retry in onSkip again ([c40e986](https://github.com/doc-detective/doc-detective/commit/c40e986ea7e9f89ff7ca7ad2d4db22e6e2947d01))
* **schemas:** echo the authored boolean in the click error ([9ce0cc2](https://github.com/doc-detective/doc-detective/commit/9ce0cc2ed9c988df0a245680e1921e39862e4cdc))
* **schemas:** keep authored booleans and numbers through coercion ([2380d55](https://github.com/doc-detective/doc-detective/commit/2380d559a14d56fede0be8059ed0065b0595895e))
* **schemas:** keep authored booleans and numbers through coercion ([ab45c4d](https://github.com/doc-detective/doc-detective/commit/ab45c4d2b4ceb414ca2544c15f895501fea31ab8))
* **schemas:** list number first in wait's type array ([cd66e7c](https://github.com/doc-detective/doc-detective/commit/cd66e7cef91941fac1dea924547b105b576fa1bf))
* **schemas:** list number first in wait's type array ([fd7809c](https://github.com/doc-detective/doc-detective/commit/fd7809ceb1c197e6179b70863ba0750fea045bc5))
* **schemas:** name the locator a find.type can't set ([05c23ef](https://github.com/doc-detective/doc-detective/commit/05c23ef87f5abe1936acb7c229f22cfe3e7fb8ce))
* **screenshot:** skip screenshot: false before loading the image libraries ([3726182](https://github.com/doc-detective/doc-detective/commit/37261826b8d41c4e1e76dee6c29b6537eeae16b2))
* **scripts:** suggest ADR numbers from 01000, past the reserved range ([96a5069](https://github.com/doc-detective/doc-detective/commit/96a506936c2b1ecf835abb394eb7f5c0c5d61001))
* **startSurface:** fail every app workingDirectory, including "." ([d211274](https://github.com/doc-detective/doc-detective/commit/d21127425e9e430008858563a60fb1c1822409a5))
* **telemetry:** find the package version from the CommonJS build ([e1d4ea6](https://github.com/doc-detective/doc-detective/commit/e1d4ea626212fdab987e038bd343269a6c4d2c70))
* **telemetry:** replace every space in flattened summary keys ([25af89c](https://github.com/doc-detective/doc-detective/commit/25af89c4e3a7a11afe3057b3d92335184d607530))
* **telemetry:** send a runTests event even when results have no summary ([cb6308e](https://github.com/doc-detective/doc-detective/commit/cb6308ebe3376992e7db3c560dd99d8217c9fea9))
* **telemetry:** send core_version as unknown when its own version can't be read ([aa45e30](https://github.com/doc-detective/doc-detective/commit/aa45e30caed6e6d4811eae9a007bdad5dce401e6))
* **wait:** name the variable that didn't resolve ([40de8ce](https://github.com/doc-detective/doc-detective/commit/40de8ce0bd1edc3a9cf4dbead2c7ede079e1597d))


### Features

* **agents:** pin agent-tools to the v2 tag ([c6405c0](https://github.com/doc-detective/doc-detective/commit/c6405c0c99e420b178ff526aa2bdc8b6b85adffb))
* **checkLink:** add a per-attempt timeout ([799e4af](https://github.com/doc-detective/doc-detective/commit/799e4afabef1157e30ed871628bd2671c9309430))
* **report:** record the run environment and start times ([cbbbf66](https://github.com/doc-detective/doc-detective/commit/cbbbf66350711722d63a2a12b4a8a01046dc8ce5))
* **runner:** report nothing_tested and interrupted outcomes ([84c8f48](https://github.com/doc-detective/doc-detective/commit/84c8f48f4b1eddffa0cc90822ab02e2845516f92))
* **runShell:** set the pseudo-terminal size ([25b80d8](https://github.com/doc-detective/doc-detective/commit/25b80d803fea0d164ad2f08ccc8f153b04fa4a9b))


### Reverts

* **runner:** move the runner outcome reasons to their own PR ([471cc8f](https://github.com/doc-detective/doc-detective/commit/471cc8f2b9bbae0bb499c67c35acac059828a251))


### BREAKING CHANGES

* a cookie path or directory that's empty or blank, or a
goTo, checkLink, or httpRequest URL that starts with //, makes the spec
invalid, and the run exits 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a find.click object takes only button and duration, and
find.click can't be a whole variable. Move locators and timeout onto
find itself, and write the button name or true instead of a variable.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* An empty `reporters` list in config means no reporters,
instead of the defaults.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* A step-level `onSkip` entry with `retry` now makes the
spec invalid, and `validate()` rejects a config_v3 object that sets both
`beforeAll` and `beforeAny`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* Setting both DOC_DETECTIVE_DEBUG and
DOC_DETECTIVE_RUNTIME_DEBUG exits 2. A relative output or cacheDir in
DOC_DETECTIVE_CONFIG resolves against the working directory, and one in the
user config resolves against the user config's folder.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a goTo or httpRequest timeout of 0 or less makes the spec
invalid, and the run exits 2. Remove it or set the milliseconds to wait.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a timeout of 0 on runShell, runCode, or a startSurface
process or app descriptor makes the spec invalid (exit 2), with
"timeout: must be >= 1". Version 4 treated it as the 60000 default in
runShell and runCode. Leave the key out to use the default.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a saveCookie or loadCookie string with a folder but no
.txt file name, or exactly ".txt", exits 2 instead of failing the step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* "click": true and "click": false, a find.click string
other than left, right, or middle, a find.type with a locator, and a
negative browser timeout or inputDelay make the spec invalid, so the run
exits 2. Quote the text to click it: "click": "true".
* report steps show the effective browser step. A
find.click that clicks appears as {button, duration}, so read
find.click.button. A type step's keys is always a list. A swipe
direction appears as {direction, distance, duration}.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* --reporters no longer takes space-separated names; use one
comma-separated list (-r terminal,html). Repeating -r, -i, -t, -s, or
install agents --agent exits 2. Config reporters accepts only terminal,
json, html, runFolder, junit, and markdown, spelled exactly. runTests returns
an empty report rather than null when it finds no tests, and a dry run no
longer prints its plan to stdout.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a goTo or httpRequest URL that only contains a variable,
such as "foo $X", is invalid; start it with the variable, http://,
https://, or /. httpRequest request.headers values must be strings. A
saveCookie or loadCookie object path without a directory resolves under
outputDir, not the spec's folder.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a negative wait or runShell/runCode timeout makes a spec
invalid (exit 2), and a timeout of 0 now times out at once instead of
using 60000. startSurface and surface reject "browser": "edge", which used
to open Chrome, and a bare "edge" surface names a process. A device
descriptor with orientation, udid, or provider is invalid. Reports show
the effective step for these actions, such as "wait": 5000 for
"wait": true and ["web"] for "closeSurface": "web".

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `screenshot: true`, `screenshot: {}`, and `record: true`
write to `outputDir` instead of the current folder. URL-reference captures
move to the run folder. Relative paths in a spec loaded from a URL resolve
against `outputDir`. Reports show the effective capture step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* --cache-dir now beats DOC_DETECTIVE_CACHE_DIR. DOC_DETECTIVE
is deprecated, ranks below DOC_DETECTIVE_CONFIG and flags, and its container
key no longer allows unsafe steps. A config-level loadVariables file no longer
overrides shell variables. A config file's relative output and cacheDir
resolve against the config file. DOC_DETECTIVE_* booleans read 0, false, no,
and off as off, so DOC_DETECTIVE_SKIP_AUTO_UPDATE=0 checks for updates.
./browser-snapshots is no longer used. The JS API no longer reads
DOC_DETECTIVE.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* report steps show the effective object form. A step
written as "goTo": "https://example.com" reports goTo as an object with
url, timeout, params, and waitUntil, so read goTo.url instead of goTo.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* The config key `beforeAny` is renamed `beforeAll`.
`beforeAny` still works with a warning, but a config that sets both now
exits 2, and the v2 config upgrade and the resolved config carry
`beforeAll` instead of `beforeAny`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* Config validation errors have a new text. The CLI prints
`Error: Invalid config in <source>:`, one line per problem, and a reference
link, instead of AJV's raw error string. The JS API throws `Invalid config:`
with the same lines, instead of `Invalid config object: … Exiting.` Invalid
specs are named relative to the working directory.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* A step-level `stop: "spec"`, `stop: "run"`, or
`goToTest`, and a test-level `stop: "run"`, `retry`, or `goToStep`, now
make the spec invalid, so the CLI exits 2. Version 4 downgraded the stop
scopes with a warning and ignored the rest.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.9](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.8...v5.0.0-v5-rc.9) (2026-11-08)


### Bug Fixes

* **reporters:** label HTML report steps from common's stepActions ([83b517c](https://github.com/doc-detective/doc-detective/commit/83b517c72ca536895770eb1a6074ca1619ddb7ec))


### Features

* **common:** export stepActions and publish per-schema files ([b647ea4](https://github.com/doc-detective/doc-detective/commit/b647ea44d11737301552d2b343645137d8fabf58))

# [5.0.0-v5-rc.8](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.7...v5.0.0-v5-rc.8) (2026-11-07)


### Bug Fixes

* **core:** leave the caller's config unchanged in setConfig ([fdffe23](https://github.com/doc-detective/doc-detective/commit/fdffe23cec18423f8e73dad16103859e39b1b4c6))


### Features

* **runner:** report nothing_tested and interrupted outcomes ([4b830ae](https://github.com/doc-detective/doc-detective/commit/4b830ae864370d723606c7263d3dafba01339a7f))

# [5.0.0-v5-rc.7](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.6...v5.0.0-v5-rc.7) (2026-11-06)


### Bug Fixes

* **detection:** keep HTTP header values that contain spaces ([2f085a5](https://github.com/doc-detective/doc-detective/commit/2f085a54b871e5cafa9fec3dba57a6ed82c33b98))

# [5.0.0-v5-rc.6](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.5...v5.0.0-v5-rc.6) (2026-11-06)


* feat(detection)!: detect tests with selectors ([0ce2539](https://github.com/doc-detective/doc-detective/commit/0ce2539299c1ba3d42e554b1a420415fccc40b3a))
* feat(detection)!: move the built-in fileTypes to selectors ([9071338](https://github.com/doc-detective/doc-detective/commit/9071338a561b0e1f1fe11ff3303aea951d5c8d3e))


### Bug Fixes

* **detection:** drop a regex statement that a container already found ([35283c2](https://github.com/doc-detective/doc-detective/commit/35283c2d4d38c055b35cd03b67e11269da866f33))
* **detection:** give each built-in its own copy of the shared definitions ([ad89131](https://github.com/doc-detective/doc-detective/commit/ad891312fb175c7f7e0969c8835b41546bcef8d9))
* **detection:** keep selector statements in document order ([ec91a47](https://github.com/doc-detective/doc-detective/commit/ec91a47d0c0891517de47d7f5a61f4123bf58871))
* **detection:** read a Markdown attribute list of any length ([ebb76cb](https://github.com/doc-detective/doc-detective/commit/ebb76cb6b4580873684944b7e19c2a53875a4af2))
* **detection:** read an AsciiDoc language only from the source style ([dc0c547](https://github.com/doc-detective/doc-detective/commit/dc0c547f631ee1b204276b839124f0aae9647e9f))
* **detection:** reject a match capture on a definition without regex ([bb2b826](https://github.com/doc-detective/doc-detective/commit/bb2b826d8b28e5f3dcc1991131a3ba07a6ef9555))
* **detection:** return a copy from detectFileTypeFromContent ([27a6973](https://github.com/doc-detective/doc-detective/commit/27a6973b54800b271e8a9d6ca786e46f15c82bf6))
* **detection:** treat a node with no main text as empty ([0a5157b](https://github.com/doc-detective/doc-detective/commit/0a5157bcceac8e515a45421834977f9da5c80dd4))


### Features

* **detection:** parse HTML, DITA, and AsciiDoc for selectors ([730dd7a](https://github.com/doc-detective/doc-detective/commit/730dd7a8e8fc9bdf1ac2c61b2bff9c0d2b2c25f7))
* **lsp:** read inline statements the way the runner does ([b864537](https://github.com/doc-detective/doc-detective/commit/b8645376836b98909894edf8c32fb8487617d1a0))


### BREAKING CHANGES

* with step detection on, a default config detects
different steps. AsciiDoc and HTML now detect steps, and DITA detects
screenshots, requests, and code blocks. Statements and steps inside code
samples no longer run, json code blocks no longer become runCode steps,
and bold text is captured as it renders. The DITA <data name="step"> form
is gone. Tests without a testId get new generated IDs when their steps
change. The upgrade guide lists every difference.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* custom and executable file types, their
inlineStatements, and their markup definitions reject unknown keys. Before,
any object with extensions passed as an executable file type, so these
keys were never checked. A markup definition needs regex or exactly one
selector kind, string actions must be action names, and an executable
file type can't have markup. Action objects are now checked as steps only
after $n replacement, as detection already did.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.5](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.4...v5.0.0-v5-rc.5) (2026-11-06)


* feat(runCode)!: accept py and js as languages ([6167609](https://github.com/doc-detective/doc-detective/commit/6167609eeb48ebddfb09b222967f46baf8e92d0b))


### BREAKING CHANGES

* with step detection on, a ```py or ```js fence in Markdown
now becomes a runCode step. The step is still unsafe, so it runs only with
allowUnsafeSteps. A test without its own testId gets a new generated ID when
it gains the step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.4](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.3...v5.0.0-v5-rc.4) (2026-11-06)


* fix(core)!: use common's default fileTypes table in the runner ([c4d6231](https://github.com/doc-detective/doc-detective/commit/c4d6231bd5da57cce922c9b40521a0b9732d1fc4))


### BREAKING CHANGES

* with step detection on, a Markdown typing instruction
with a capitalized verb, such as `Type "kittens"`, now becomes a type
step. A test without its own testId gets a new generated ID when it
gains a step.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.3](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.2...v5.0.0-v5-rc.3) (2026-11-05)


* feat(api)!: trim the JS exports, and name reports after the run ID ([81161a2](https://github.com/doc-detective/doc-detective/commit/81161a2a74377c618da1ae651bb9424fb394a0d7)), closes [#340](https://github.com/doc-detective/doc-detective/issues/340)
* feat(cli)!: exit 2 when every spec skips ([fe20ec9](https://github.com/doc-detective/doc-detective/commit/fe20ec913b8f282099ca8dcaad816752cb2603ae))
* feat(report)!: declare the report contract, and fix the --plain browser column ([de6c323](https://github.com/doc-detective/doc-detective/commit/de6c323aeba515049d6af24167d42a983ac24261))
* feat(schemas)!: reject unknown keys on specs and steps ([1f33d00](https://github.com/doc-detective/doc-detective/commit/1f33d008f0d783bee44ea04f3286c1b65d2c2c1a))
* fix(core)!: stop checks passing without testing anything ([4d2d800](https://github.com/doc-detective/doc-detective/commit/4d2d8000a86cb30fdcb115aa4ce8f2bd9b4dd661)), closes [#424](https://github.com/doc-detective/doc-detective/issues/424) [#216](https://github.com/doc-detective/doc-detective/issues/216) [#215](https://github.com/doc-detective/doc-detective/issues/215) [#720](https://github.com/doc-detective/doc-detective/issues/720) [#711](https://github.com/doc-detective/doc-detective/issues/711)


### Bug Fixes

* **cli:** name a spec-level reason when every spec skips ([1cd08dd](https://github.com/doc-detective/doc-detective/commit/1cd08ddd099ed5bbee3563ad0110e12637b092c0))
* **core:** keep internal and v2 steps working under strict keys ([5ebd6b8](https://github.com/doc-detective/doc-detective/commit/5ebd6b83544c6535c9443c23fa3552d5e7a9a624))
* **core:** only upgrade steps merged from before and after files ([ee091e9](https://github.com/doc-detective/doc-detective/commit/ee091e97e7ecc98ce159968a3c10880596b8e08e))
* **report:** declare result fields on the step's common keys ([a78d3db](https://github.com/doc-detective/doc-detective/commit/a78d3dbf2b209680144b92e7a5415039aca2778d))
* **schemas:** keep variables as strings, and regenerate the CLI reference ([9ef7e14](https://github.com/doc-detective/doc-detective/commit/9ef7e14e4556ac3afe366bbb238284953fc6e120))


### BREAKING CHANGES

* doc-detective no longer exports detectTests, detectAndResolveTests,
resolveTests, readFile, or resolvePaths, and the doc-detective/cli path is gone. The
json and html reporters' file suffix is now an ISO-style run ID.
* a run where every spec is SKIPPED now exits 2 instead of 0. Limit
platform-only jobs to their platform, or use --no-exit-on-fail.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* conditions with a broken or empty jq() query, or that are only
text such as an unset $VAR, are now false. A step with two actions, a duplicate
testId in a spec, and a missing before or after file now make the spec invalid, and
exit 2. A failed evaluation in step variables and object-shaped assertions now fail
the step.
* an unknown key on a spec or step, or in a click, runCode, record,
or dragAndDrop object, makes the spec invalid, so the run exits 2. So does an
invalid inline step or an invalid step in a before or after file. Use
--no-exit-on-fail to skip those specs while you fix them.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* validating with report_v3 now requires `summary`. The fourth
--plain column prints the browser's name instead of `[object Object]`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.2](https://github.com/doc-detective/doc-detective/compare/v5.0.0-v5-rc.1...v5.0.0-v5-rc.2) (2026-11-05)


* build(node)!: raise the Node floor to 24.15, and test on 26 ([20dc1ec](https://github.com/doc-detective/doc-detective/commit/20dc1ec7fc1c7ed2c3ee70d071f614807d576ce9))


### BREAKING CHANGES

* Doc Detective now needs Node.js 24.15 or later. Node.js 22 gets
an EBADENGINE warning at install and isn't supported.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [5.0.0-v5-rc.1](https://github.com/doc-detective/doc-detective/compare/v4.41.5...v5.0.0-v5-rc.1) (2026-11-04)


* feat(cli)!: add user config, .env loading, and XDG paths ([e9e2082](https://github.com/doc-detective/doc-detective/commit/e9e2082a9ad6b1e405fed17538b750d840f8c633))
* feat(cli)!: exit on outcomes, and make --output a results file ([ff21590](https://github.com/doc-detective/doc-detective/commit/ff21590db4c270f6fdd24a487b787f55286cc37b))
* feat(cli)!: lay out the v5 commands and deprecate old arguments ([9fa2ac2](https://github.com/doc-detective/doc-detective/commit/9fa2ac2b2e1ed338fbd5ae6b4b57e9047927a4f0))
* feat(cli)!: rewrite help text and error messages ([176aa9a](https://github.com/doc-detective/doc-detective/commit/176aa9a1a2d655be3980a864b0d88180389203a2))
* feat(cli)!: separate results from logs, and honor color and debug scopes ([91d1474](https://github.com/doc-detective/doc-detective/commit/91d14749c2a6d21b1f7cbcac7a770a64937b7f4f))
* refactor(cli)!: replace yargs with commander ([ef831c8](https://github.com/doc-detective/doc-detective/commit/ef831c8c01ab0fc57d774f92f321f4e792a7d833))


### Bug Fixes

* **cli:** carry v2 config output into outputDir ([d4f0934](https://github.com/doc-detective/doc-detective/commit/d4f09344f8853531f1196a9c771cf1406822b754))
* **cli:** explain a dry run that finds no tests ([ad2a46c](https://github.com/doc-detective/doc-detective/commit/ad2a46c027aaff77cec63343e134b1caabfa6491))
* **cli:** explain invalid specs and bad settings without noise ([98d7d8c](https://github.com/doc-detective/doc-detective/commit/98d7d8c3839a9954e68982fd462e8a980728cd76))
* **cli:** ignore a maintenance tag that holds another major ([c252597](https://github.com/doc-detective/doc-detective/commit/c25259782f49fe7d930bc50807ddda2493806334))
* **cli:** keep terminal examples out of the generated reference ([e4244f3](https://github.com/doc-detective/doc-detective/commit/e4244f374b6c4f85db0c0001beb1acdd63bd2daf))
* **cli:** keep the spinner out of interrupts and NO_COLOR ([0bbe5b8](https://github.com/doc-detective/doc-detective/commit/0bbe5b889f921c5d2ed80c6dd10bc8949e5b1b36))
* **cli:** repair the reference generator, and pin the runner's results file ([40130bf](https://github.com/doc-detective/doc-detective/commit/40130bfc4d0c4bf4555a25f9241fc75daeab9994))
* **hints:** link hints and README to live docs pages ([957e201](https://github.com/doc-detective/doc-detective/commit/957e201ac47fddf83c180f49ffb6dc18c290e9ac))


### Features

* **cli:** announce interrupts, and add --no-input ([c0ac524](https://github.com/doc-detective/doc-detective/commit/c0ac524b85b290af67ceb46232a3fbab069f838f))


### BREAKING CHANGES

* a `.env` no longer overrides variables set in the shell. New
installs cache under XDG paths instead of ~/.doc-detective. The telemetry notice
prints once per machine on stderr rather than on every run.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* help text and error wording changed throughout, including the
`install` usage line that scripts could match.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* logs and warnings moved from stdout to stderr, and lose their
(INFO)-style labels by default. The terminal summary format changed, and
`See detailed results at` became `Results:` with a relative path. Use --json or
-o for machine-readable results. DOC_DETECTIVE_DEBUG now adds debug output to a
real run instead of replacing it with a dump: use `doc-detective debug` for
that. DEBUG now also turns on debug output. -l silent now silences the reporter.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* a failed test now fails the run with exit code 1, and an empty
or invalid run exits 2. Use --no-exit-on-fail or exitOnFail: false to keep exit
0. --output now names the JSON results file, and a folder there is an error.
Use the new --output-dir and outputDir for folders. Runs no longer write
testResults-<timestamp>.json to the current directory by default.
--concurrent-runners needs a value: a number or `auto`. Invalid --shell,
--browser-fallback, --verification, --log-level, and --reporters values now
exit 2.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* the doc-detective-lsp and doc-detective-runner bins and the
install-agents alias are removed. Use `doc-detective lsp`, `doc-detective
runner`, and `doc-detective install agents`. `-a` and `-s` are removed from
`install agents`, and --silent from `install`, in favor of `-l silent`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* flags that don't apply to a subcommand are now rejected
there, such as `install browsers --reporters json`. Parse errors use
commander's wording, and `--dryRun`-style spellings no longer parse, except
`--logLevel`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [4.43.0](https://github.com/doc-detective/doc-detective/compare/v4.42.1...v4.43.0) (2026-11-09)


### Bug Fixes

* **cli:** clear the masking row's flag when each runTests call starts ([a6d4257](https://github.com/doc-detective/doc-detective/commit/a6d4257a2cadc904b78b352f5dd1f54396e9a4b7))
* **cli:** read the masking row's flag per run, and keep the capture defaults in the CLI reference ([779ee81](https://github.com/doc-detective/doc-detective/commit/779ee81184dc248557c7f48f20eeae1b5514160a))
* **cli:** warn on 4.x about 5.0's browser, capture, and masking defaults ([eb6626f](https://github.com/doc-detective/doc-detective/commit/eb6626f97192b000426af7e3d1d6f3644cce074f))


### Features

* **config:** accept publicVariables on config, specs, and tests ([77b21dc](https://github.com/doc-detective/doc-detective/commit/77b21dc07813e7cd656f960063c3eb5622abdef0))

## [4.42.1](https://github.com/doc-detective/doc-detective/compare/v4.42.0...v4.42.1) (2026-11-08)


### Bug Fixes

* **openapi:** check the ref parser's http resolver before overriding it ([7452aca](https://github.com/doc-detective/doc-detective/commit/7452aca7e5504660151fdaba263970acba23f250))

# [4.42.0](https://github.com/doc-detective/doc-detective/compare/v4.41.6...v4.42.0) (2026-11-08)


### Bug Fixes

* **checkLink:** redact the URL in network error messages ([f5cf1b6](https://github.com/doc-detective/doc-detective/commit/f5cf1b6d10a1a4f60ffd41e3f6c6af3e3ca517de))
* **cli:** answer help and version despite conflicting local-URL switches ([bce1cb6](https://github.com/doc-detective/doc-detective/commit/bce1cb6fa5b627448be5581f7ee46ef6e1726e2f))
* **click:** fail a boolean click with a hint to quote it ([1e5f270](https://github.com/doc-detective/doc-detective/commit/1e5f270a197462cd2db5bf949b853b9790ffe57e))
* **cli:** don't suggest --no-exit-on-fail to an --exit-on-fail user on an empty run ([8fa3c82](https://github.com/doc-detective/doc-detective/commit/8fa3c823d14cf390a02ba6f687e79d4972e379eb))
* **cli:** don't warn in hosted runner logs, and list --silent for status ([d02051b](https://github.com/doc-detective/doc-detective/commit/d02051b7d24b2d43d336a40f9526ea62393c59f7))
* **cli:** lead the --output folder warning with what to do ([c751bac](https://github.com/doc-detective/doc-detective/commit/c751bac7439c746622987337244894d3bf8d2bd3))
* **cli:** print unknown for --version when the version can't be found ([b221fce](https://github.com/doc-detective/doc-detective/commit/b221fce2c0e585fd05eadd8a7749ab0089214854))
* **cli:** read a v-prefixed major in the self-update check, and fail closed ([b957193](https://github.com/doc-detective/doc-detective/commit/b9571935e5a64359ad3e383aabb052532d547368))
* **cli:** read install --silent from raw arguments, and type removed bin names ([31dcadf](https://github.com/doc-detective/doc-detective/commit/31dcadf909b776fa81c68d1ad1f4fc585c068063))
* **cli:** refuse conflicting local-URL switches for every command ([90984ec](https://github.com/doc-detective/doc-detective/commit/90984ecb914d51c6e0f8128b1b9186bd12476794))
* **cli:** send self-update warnings to stderr by default ([da5fa6a](https://github.com/doc-detective/doc-detective/commit/da5fa6aa60d1b5471ff37df09c6eb254ec4ca23f))
* **cli:** show the new-major notice at warning level, and clarify two upgrade warnings ([4d193cb](https://github.com/doc-detective/doc-detective/commit/4d193cb16f204dbb8474c537ab7a8e2164510c6c))
* **cli:** warn on stderr about what 5.0 changes or removes ([50fc518](https://github.com/doc-detective/doc-detective/commit/50fc5186c4743a7daff8859d445bfb853b32bb7e))
* **config:** accept every Node os.arch() value for environment.arch ([3738423](https://github.com/doc-detective/doc-detective/commit/3738423edfeb282f32ceff51787759814d7fc60b))
* **config:** use Node's os.arch() values for environment.arch ([a0dd40d](https://github.com/doc-detective/doc-detective/commit/a0dd40dfab045df8cbc61f9c64e7214e9701be21))
* **core:** end readFile's warning at one period when the cause is empty ([466ee02](https://github.com/doc-detective/doc-detective/commit/466ee02eb0ca8d644296f16fc71993e0c3c7eb4e))
* **core:** end readFile's warnings with a period ([934ac14](https://github.com/doc-detective/doc-detective/commit/934ac1463619c47d9c68805f38ee6e48d585c4bb))
* **core:** give readFile's warnings one form, "Couldn't read <x>: <reason>." ([deb0896](https://github.com/doc-detective/doc-detective/commit/deb08969c7540c478cdbe748fc6ad5ca28fdaa31))
* **core:** look a guarded hop's host up once per hop ([f3066f3](https://github.com/doc-detective/doc-detective/commit/f3066f3b0ced7f07556ab15740005ec992c3c253))
* **core:** mark guard refusals with UrlGuardError ([fae7ecf](https://github.com/doc-detective/doc-detective/commit/fae7ecfda4706eca4fa7c821dac8d8afe7f315d1))
* **core:** print readFile warnings through log() ([6ba2b7a](https://github.com/doc-detective/doc-detective/commit/6ba2b7a6edcaeada7d8a0cc4a25439142eaafe23))
* **core:** read a remote file's extension from its URL path, not its query ([2bb7709](https://github.com/doc-detective/doc-detective/commit/2bb7709f8fb2d57810da8487fee54c6818d8b278))
* **core:** report conflicting local-URL switches as is on screenshot steps ([7dcabae](https://github.com/doc-detective/doc-detective/commit/7dcabae1f222b0574102211505374566e0342c04))
* **core:** report the redirect limit before a missing Location header ([a54f2cd](https://github.com/doc-detective/doc-detective/commit/a54f2cd03012c25e1ef18acad855c031b9d314a6))
* **core:** treat a blank error message as no cause in readFile warnings ([6309375](https://github.com/doc-detective/doc-detective/commit/63093756551dc4f95e8f299bfe933ee866275bb7))
* **docs:** add a preview page for the 5.0 upgrade ([83a2c5b](https://github.com/doc-detective/doc-detective/commit/83a2c5bdddeb8cecf26d331867cd1e10d51894be))
* find the package root from the CommonJS build ([fc13ba3](https://github.com/doc-detective/doc-detective/commit/fc13ba3eeb40769a45d93dfd5d03037966902c7c)), closes [#820](https://github.com/doc-detective/doc-detective/issues/820)
* handle an unknown own version in the update check and verified-by ([b194859](https://github.com/doc-detective/doc-detective/commit/b194859489a67a6848d7e56ec1df762500ac5e18))
* **heretto:** upload only when an integration sets uploadOnChange to true ([0c051db](https://github.com/doc-detective/doc-detective/commit/0c051db53d7a64b75a815ee39a1136e766e0a285))
* **heretto:** word the upload skip reason like other skips ([1a6d0cb](https://github.com/doc-detective/doc-detective/commit/1a6d0cb25a343a8986157af14b7e55356cce9b13))
* **hints:** point the addConfigFile $schema at this repo's config schema ([39ad66e](https://github.com/doc-detective/doc-detective/commit/39ad66ed50f7a8fae87e004e286139430c8b0950))
* **httpRequest:** accept a single integer for statusCodes ([f180d03](https://github.com/doc-detective/doc-detective/commit/f180d03266d96f9f261a407bbc62884dfc7fbc16))
* **integrations:** keep details in uploadResults when the upload throws ([3dbcd2d](https://github.com/doc-detective/doc-detective/commit/3dbcd2df0dcfc702eafc38cac0a20cfaa6d96fc7))
* **integrations:** log the uploadOnChange skip with its Skipped reason ([4b31662](https://github.com/doc-detective/doc-detective/commit/4b3166247e83b6c08680ac3b4c500217d3d34a16))
* **integrations:** start uploads when any integration sets uploadOnChange ([f5d287a](https://github.com/doc-detective/doc-detective/commit/f5d287a39c50bad1f37b44a177b921cd29bfe6df))
* **integrations:** word the upload skip warnings in the message style ([6a45f7c](https://github.com/doc-detective/doc-detective/commit/6a45f7c2335ba2f555214bfb8cfe678b7660f67a))
* **openapi:** fail a missing description with one message naming the cause ([786c1d1](https://github.com/doc-detective/doc-detective/commit/786c1d1d674c4e8ca54123880d9930615f50ebf0))
* **openapi:** fail an invalid description with one message naming the parse error ([cab81e9](https://github.com/doc-detective/doc-detective/commit/cab81e9389d4cd4c18aafc92a5bfa37e64af331e))
* **openapi:** make $ref refusals UrlGuardErrors ([ed65056](https://github.com/doc-detective/doc-detective/commit/ed65056f8dd71ed10eff6eac810fead5cdb23a18))
* **openapi:** name a description that can't be read ([50ddb8c](https://github.com/doc-detective/doc-detective/commit/50ddb8cc5df1b0265d8df13ae8188b84f3b13cfd))
* **openapi:** name a redirected document by the URL that was given ([c80a637](https://github.com/doc-detective/doc-detective/commit/c80a637626f182f583ed0efd0ebc10373594f16b))
* **openapi:** name the $ref and document when its host doesn't resolve ([1554810](https://github.com/doc-detective/doc-detective/commit/155481090d8d63bfe2caf5617a2bcfda2661fc7d))
* **openapi:** name the address in connect-time $ref refusals ([d652c66](https://github.com/doc-detective/doc-detective/commit/d652c661f9b33472e9ae6481b82c33593a9ec7e0))
* **openapi:** name the address in pre-connect $ref refusals ([ea74889](https://github.com/doc-detective/doc-detective/commit/ea748899919e4b32dd15072d94611ff4558d4a00))
* **openapi:** redact local-file $refs in refusals and type getGuarded options ([a6e2fbc](https://github.com/doc-detective/doc-detective/commit/a6e2fbc6f80cbc8af955c7eb332dd44dd85898be))
* **openapi:** refuse a description that isn't an object ([793c540](https://github.com/doc-detective/doc-detective/commit/793c540f50b23e4c73848d978c31b5f10ada0281))
* **openapi:** reject an array description as not an object ([a230bd7](https://github.com/doc-detective/doc-detective/commit/a230bd7d4a8d9086e4a2ea51e34d338c7b1982c8))
* **openapi:** stop the spurious JSON parse warning on remote .json roots ([19f5c67](https://github.com/doc-detective/doc-detective/commit/19f5c678f49dc665b93f7c2e383d9885098e261b))
* **openapi:** word a $ref's refused redirect as a $ref refusal ([a8a3c3c](https://github.com/doc-detective/doc-detective/commit/a8a3c3c633621bab8b06295eb3cbc7e63a99a8ee))
* **pty:** find the probe worker from the CommonJS build ([0ada54b](https://github.com/doc-detective/doc-detective/commit/0ada54b93dbe51c694554f0854faaaf87ca0103f)), closes [#501](https://github.com/doc-detective/doc-detective/issues/501)
* **release:** accept any case of ALLOW_MAJOR_RELEASE, and fail on missing arguments ([b4ae936](https://github.com/doc-detective/doc-detective/commit/b4ae936bd33932073a4495ef4dfa8d4d804e4c0c))
* **report:** keep authored and odd values out of run metadata ([7a13d04](https://github.com/doc-detective/doc-detective/commit/7a13d04d417e4c59741766ed32ba52e1a7853972))
* **schemas:** accept any $schema URL on spec, test, step, context, and config ([ffffc7e](https://github.com/doc-detective/doc-detective/commit/ffffc7ead1dab2b08dadf115665914285e3ef492))
* **schemas:** keep authored booleans and numbers through coercion ([ab45c4d](https://github.com/doc-detective/doc-detective/commit/ab45c4d2b4ceb414ca2544c15f895501fea31ab8))
* **schemas:** list number first in wait's type array ([fd7809c](https://github.com/doc-detective/doc-detective/commit/fd7809ceb1c197e6179b70863ba0750fea045bc5))
* **security:** allow local URLs by default and block public-to-private hops ([ff35aa1](https://github.com/doc-detective/doc-detective/commit/ff35aa1d5a487fa46e5bc4d691e27c092ed91477))
* **security:** block private $refs reached through a public document ([dfa0e5c](https://github.com/doc-detective/doc-detective/commit/dfa0e5c147c2ff0395e5784b04e137adcb6e13d2))
* **security:** classify 6to4, IPv4-translated, and site-local IPv6 ([606019c](https://github.com/doc-detective/doc-detective/commit/606019c97bb15a73b688d99a35dc2dbea44f6c02))
* **security:** classify all embedded-IPv4 and link-local IPv6 forms ([523d010](https://github.com/doc-detective/doc-detective/commit/523d010c91ffe2f03a94afac3f4548e1da287194))
* **security:** don't refuse a private proxy at connect time ([ae49bef](https://github.com/doc-detective/doc-detective/commit/ae49bef802f386d79b5513b0aa8553aabfc8aeb1))
* **security:** fail closed on OpenAPI $refs once a public document is read ([7758eb5](https://github.com/doc-detective/doc-detective/commit/7758eb521e2b9126c38b15104683204dddcff32e))
* **security:** guard the OpenAPI root fetch and classify every hop ([f9a0bab](https://github.com/doc-detective/doc-detective/commit/f9a0bab2499597430c826adc91c886fdc3f635cb))
* **security:** refuse local file $refs from a public OpenAPI document ([88541c0](https://github.com/doc-detective/doc-detective/commit/88541c08aa045215ce9fe9b6f7e8ff3469568ecd))
* **security:** refuse private addresses at connect time on guarded hops ([39411e9](https://github.com/doc-detective/doc-detective/commit/39411e952036aeaea9a2ff76f66af6489819686b))
* **security:** refuse redirects to non-HTTP schemes, fix path-ref tests on POSIX ([611d308](https://github.com/doc-detective/doc-detective/commit/611d3083939ef5d59875a2cf7616039be9b9a420))
* **security:** stop double-prefixing guard messages on screenshot steps ([b7e9429](https://github.com/doc-detective/doc-detective/commit/b7e942999656f342552c55166d8079fd2302eeb6))
* **telemetry:** find the package version from the CommonJS build ([e1d4ea6](https://github.com/doc-detective/doc-detective/commit/e1d4ea626212fdab987e038bd343269a6c4d2c70))
* **telemetry:** replace every space in flattened summary keys ([607b135](https://github.com/doc-detective/doc-detective/commit/607b135c2af4e0b2329b6978d930e7e8c3a94af8))
* **telemetry:** send core_version as unknown when its own version can't be read ([67f4557](https://github.com/doc-detective/doc-detective/commit/67f455729b3fbeed22d76e7e1b1ccf1f1498f340))
* **update:** keep auto-update within the current major ([8499e33](https://github.com/doc-detective/doc-detective/commit/8499e33fa3d0932b62a9e8ea6c84cd319de24f0e))
* **upgrade:** document per-process dedupe, and tidy two rows ([29b78b0](https://github.com/doc-detective/doc-detective/commit/29b78b09ebdcd0ba2bc8bfc747bedbdef4938868))
* **upgrade:** keep spec checks from failing runs, and tighten their messages ([1f0dbd3](https://github.com/doc-detective/doc-detective/commit/1f0dbd3a3d7755a601415cd3ab81eff7bf72d261))
* **upgrade:** paste-ready --test and --spec fix, and no checkLink timeout row ([8144365](https://github.com/doc-detective/doc-detective/commit/81443657076b356c989988fe8f7fed26346eeb71))
* **upgrade:** skip the official images and drop the beforeAny row ([4ca62d7](https://github.com/doc-detective/doc-detective/commit/4ca62d7ca19bf218c3fd78e4bdae212d61276fc7))
* **upgrade:** tell boolean-click users they can drop the step ([6173a84](https://github.com/doc-detective/doc-detective/commit/6173a84d7f9d559266ae17d235584fe3f05ac2ba))
* **upgrade:** warn 4.x users about more 5.0 changes ([ec7bf3b](https://github.com/doc-detective/doc-detective/commit/ec7bf3bc6b645ab6c74fe6f0eb815b6f6609d8a5))
* **upgrade:** warn on a repeated flag only with two or more values ([a0342d4](https://github.com/doc-detective/doc-detective/commit/a0342d49e59aadd7e05b577d7efcc49aa3f5874d))
* **upgrade:** warn on an empty DOC_DETECTIVE_AUTOINSTALL ([59b9955](https://github.com/doc-detective/doc-detective/commit/59b99551ddcbef46e84531e8985888668b635b8a))


### Features

* **checkLink:** add a per-attempt timeout ([799e4af](https://github.com/doc-detective/doc-detective/commit/799e4afabef1157e30ed871628bd2671c9309430))
* **report:** record the run environment and start times ([cbbbf66](https://github.com/doc-detective/doc-detective/commit/cbbbf66350711722d63a2a12b4a8a01046dc8ce5))
* **runShell:** set the pseudo-terminal size ([25b80d8](https://github.com/doc-detective/doc-detective/commit/25b80d803fea0d164ad2f08ccc8f153b04fa4a9b))

## [4.41.6](https://github.com/doc-detective/doc-detective/compare/v4.41.5...v4.41.6) (2026-11-05)


### Bug Fixes

* **hints:** link hints and README to live docs pages ([957e201](https://github.com/doc-detective/doc-detective/commit/957e201ac47fddf83c180f49ffb6dc18c290e9ac))

## [4.41.5](https://github.com/doc-detective/doc-detective/compare/v4.41.4...v4.41.5) (2026-10-31)


### Bug Fixes

* **release:** say how to release past a spent version ([631a96c](https://github.com/doc-detective/doc-detective/commit/631a96c3e12c5d68cfa1448a55ca465e4b775ba2))

## [4.41.4](https://github.com/doc-detective/doc-detective/compare/v4.41.3...v4.41.4) (2026-10-30)


### Bug Fixes

* **release:** publish to npm before tagging so a failed publish leaves nothing behind ([141906d](https://github.com/doc-detective/doc-detective/commit/141906d9fe8b6382adbe931bf6655fac9c93e93d))
* **release:** refuse to reuse a published version with no recorded gitHead ([275752e](https://github.com/doc-detective/doc-detective/commit/275752e76f19708bf6e26d5618d56120d00d8d4b))
* **release:** remove the deferred-publish marker once it's read ([53ed862](https://github.com/doc-detective/doc-detective/commit/53ed86294b0fe51549fff4f07414153916413112))
* **release:** tag a partly published version instead of retrying it ([f09a507](https://github.com/doc-detective/doc-detective/commit/f09a507bc2a7025109f56a9c58f9daf736fedd25))

## [4.41.3](https://github.com/doc-detective/doc-detective/compare/v4.41.2...v4.41.3) (2026-10-30)


### Bug Fixes

* **reporter:** restore the logo's rounded bar corner in the HTML report ([fc4ceab](https://github.com/doc-detective/doc-detective/commit/fc4ceabb50a015c9be842d73135246d2621d17dd))

## [4.41.2](https://github.com/doc-detective/doc-detective/compare/v4.41.1...v4.41.2) (2026-10-30)


### Bug Fixes

* **screenshot:** don't fail the step when the window can't be restored after a failed retake ([d92212e](https://github.com/doc-detective/doc-detective/commit/d92212e78c09e38f957badeb2282d466a0ca4b9f))
* **screenshot:** retake at the reference's size and default unsized browsers to 1200x800 ([e3dc0cf](https://github.com/doc-detective/doc-detective/commit/e3dc0cfc5046fb95ccb6e14af516185586ae6587))
* **screenshot:** scope the size target to the sized window, and ignore an empty startSurface size ([1e003ef](https://github.com/doc-detective/doc-detective/commit/1e003ef07189d55bca40f50248aa7a8d567abb55))
* **viewport:** wait for a resize to reach the page before reading the viewport back ([9953649](https://github.com/doc-detective/doc-detective/commit/9953649685472c4d61a1ce5ba8c99a597afc3a44))

## [4.41.1](https://github.com/doc-detective/doc-detective/compare/v4.41.0...v4.41.1) (2026-10-23)


### Bug Fixes

* **deps:** ship WebdriverIO 10, pixelmatch 8, and the latest dependency updates ([217b5df](https://github.com/doc-detective/doc-detective/commit/217b5df4ec21c7cdc0b37743b0b5c9c91419a886)), closes [#766](https://github.com/doc-detective/doc-detective/issues/766) [#767](https://github.com/doc-detective/doc-detective/issues/767) [#768](https://github.com/doc-detective/doc-detective/issues/768)

# [4.41.0](https://github.com/doc-detective/doc-detective/compare/v4.40.6...v4.41.0) (2026-10-23)


### Bug Fixes

* **runner:** address review findings on the verification write-back ([8bd9109](https://github.com/doc-detective/doc-detective/commit/8bd91093e86b6621612eb092f994f0d7257c3546))
* **runner:** anchor and skip blocks by manni's one block rule ([4b1ac91](https://github.com/doc-detective/doc-detective/commit/4b1ac91e13d0c665d4e1e0e53c71a9dcb3cc34a5)), closes [hawkeyexl/manni#236](https://github.com/hawkeyexl/manni/issues/236)
* **runner:** clean up the temp file when an atomic write fails partway ([3c26717](https://github.com/doc-detective/doc-detective/commit/3c26717984d2f8c7415c122acca6f69d2ae6faa2))
* **runner:** collapse stale multi-line comment block in core/index.ts ([97c0864](https://github.com/doc-detective/doc-detective/commit/97c0864efdc55f7f1b0b1e0150d94e7c53133f27))
* **runner:** cut every statement out of a pin, matching manni 0101 ([7f951ad](https://github.com/doc-detective/doc-detective/commit/7f951ad3a3a3cd19defd533d17f3aa2ad8076ce5)), closes [hawkeyexl/manni#233](https://github.com/hawkeyexl/manni/issues/233)
* **runner:** fill and pin DITA <data name="manni-meta"> carriers ([ed5f7d6](https://github.com/doc-detective/doc-detective/commit/ed5f7d6506273df19545816fbe1cae588c06af44))
* **runner:** freeze a generated id in a test statement that spans lines ([c407d79](https://github.com/doc-detective/doc-detective/commit/c407d79a3ef7207967e3ff40e760e8867c887d85))
* **runner:** freeze a generated id when the test keyword isn't on the statement's first line ([827d50b](https://github.com/doc-detective/doc-detective/commit/827d50bc8db274045dca1bf8600655d18a998646))
* **runner:** keep the temp file when the Windows copy fallback fails ([0f33d1f](https://github.com/doc-detective/doc-detective/commit/0f33d1fb118176325c3024801772f931855edfae))
* **runner:** one badge per statement line; escape the BOM in FRONT_MATTER ([0e55205](https://github.com/doc-detective/doc-detective/commit/0e55205e6d9c13599613bffeec6fcafa3fa80b18))
* **runner:** pass a routed check only if every visit passed ([faae5da](https://github.com/doc-detective/doc-detective/commit/faae5da7cb1c54ba9c893e5cac878a837abb4684))
* **runner:** place badges before pinning meta statements ([10fd32c](https://github.com/doc-detective/doc-detective/commit/10fd32cfadde0fc863fe114d3b0dc99df23da525))
* **runner:** point the AsciiDoc ")" warning at the testId; test an empty list ([306400f](https://github.com/doc-detective/doc-detective/commit/306400f5af2b29b97c3c1b46fb476c4898e281dd))
* **runner:** restore the escapes in the badge-line patterns ([630e82d](https://github.com/doc-detective/doc-detective/commit/630e82dedc77ae5ee4bf128a81a72a4d1706c12b))
* **runner:** tell an authored id by the statement's testId, not a substring ([9897c23](https://github.com/doc-detective/doc-detective/commit/9897c23ee5664aef8ccb7aafed94e4919ab38777))
* **runner:** tell an authored testId by its own statement; fall back on a locked rename ([2fcaa19](https://github.com/doc-detective/doc-detective/commit/2fcaa1974cff7251e201929dceb22c18dff57291))
* **runner:** tighten badge/location schema, drop multi-line comment blocks ([3a9df19](https://github.com/doc-detective/doc-detective/commit/3a9df193fe5eaa266819aa79fc0e4824ff174c99))
* **runner:** warn when a declared statement can't be written in AsciiDoc ([eb296e0](https://github.com/doc-detective/doc-detective/commit/eb296e088357d6a4fa0aedc7a8131b5ae53fb0de))
* **runner:** warn when a statement of ours anchors nothing ([5daa7ca](https://github.com/doc-detective/doc-detective/commit/5daa7caafa8a811d4f92ad03ba05e5701075edc6))
* **runner:** warn when a statement of ours is skipped; guard edit overlap ([8215ba2](https://github.com/doc-detective/doc-detective/commit/8215ba2a34e718908e6dd7e89bb004bf9a634030))


### Features

* **runner:** add verification.write to declare or skip the write-back ([0b507f1](https://github.com/doc-detective/doc-detective/commit/0b507f144ce4dffb319b9dd3a3c8bdf3cb0657d8))
* **runner:** anchor "Last verified" badges to inline tests, no id required ([c0a020e](https://github.com/doc-detective/doc-detective/commit/c0a020e78606d107c9de0578b630d9ccc46f093e)), closes [#417](https://github.com/doc-detective/doc-detective/issues/417)
* **runner:** freeze generated test ids under verification.write: true ([ccb9525](https://github.com/doc-detective/doc-detective/commit/ccb9525d2b3e3e44d67baaa645685a5e9a59f3a7))
* **runner:** write "Last Verified On" dates back into source docs ([cf288fc](https://github.com/doc-detective/doc-detective/commit/cf288fc79152120b9b208e670d6282556a7ebdc6))
* **runner:** write verification results in manni's shared keys ([340b506](https://github.com/doc-detective/doc-detective/commit/340b506ab56de9459fc5830880774458abadde9e)), closes [hawkeyexl/manni#222](https://github.com/hawkeyexl/manni/issues/222) [hawkeyexl/manni#223](https://github.com/hawkeyexl/manni/issues/223)

# [4.41.0-last-verified-on.8](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.7...v4.41.0-last-verified-on.8) (2026-10-23)


### Bug Fixes

* **runner:** freeze a generated id when the test keyword isn't on the statement's first line ([827d50b](https://github.com/doc-detective/doc-detective/commit/827d50bc8db274045dca1bf8600655d18a998646))

# [4.41.0-last-verified-on.7](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.6...v4.41.0-last-verified-on.7) (2026-10-22)


### Bug Fixes

* **runner:** fill and pin DITA <data name="manni-meta"> carriers ([ed5f7d6](https://github.com/doc-detective/doc-detective/commit/ed5f7d6506273df19545816fbe1cae588c06af44))
* **runner:** freeze a generated id in a test statement that spans lines ([c407d79](https://github.com/doc-detective/doc-detective/commit/c407d79a3ef7207967e3ff40e760e8867c887d85))
* **runner:** point the AsciiDoc ")" warning at the testId; test an empty list ([306400f](https://github.com/doc-detective/doc-detective/commit/306400f5af2b29b97c3c1b46fb476c4898e281dd))
* **runner:** tell an authored id by the statement's testId, not a substring ([9897c23](https://github.com/doc-detective/doc-detective/commit/9897c23ee5664aef8ccb7aafed94e4919ab38777))
* **runner:** warn when a statement of ours anchors nothing ([5daa7ca](https://github.com/doc-detective/doc-detective/commit/5daa7caafa8a811d4f92ad03ba05e5701075edc6))


### Features

* **runner:** freeze generated test ids under verification.write: true ([ccb9525](https://github.com/doc-detective/doc-detective/commit/ccb9525d2b3e3e44d67baaa645685a5e9a59f3a7))

# [4.41.0-last-verified-on.6](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.5...v4.41.0-last-verified-on.6) (2026-10-22)


### Bug Fixes

* **runner:** keep the temp file when the Windows copy fallback fails ([0f33d1f](https://github.com/doc-detective/doc-detective/commit/0f33d1fb118176325c3024801772f931855edfae))

# [4.41.0-last-verified-on.5](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.4...v4.41.0-last-verified-on.5) (2026-10-22)


### Bug Fixes

* **runner:** tell an authored testId by its own statement; fall back on a locked rename ([2fcaa19](https://github.com/doc-detective/doc-detective/commit/2fcaa1974cff7251e201929dceb22c18dff57291))
* **runner:** warn when a declared statement can't be written in AsciiDoc ([eb296e0](https://github.com/doc-detective/doc-detective/commit/eb296e088357d6a4fa0aedc7a8131b5ae53fb0de))
* **runner:** warn when a statement of ours is skipped; guard edit overlap ([8215ba2](https://github.com/doc-detective/doc-detective/commit/8215ba2a34e718908e6dd7e89bb004bf9a634030))


### Features

* **runner:** add verification.write to declare or skip the write-back ([0b507f1](https://github.com/doc-detective/doc-detective/commit/0b507f144ce4dffb319b9dd3a3c8bdf3cb0657d8))

# [4.41.0-last-verified-on.4](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.3...v4.41.0-last-verified-on.4) (2026-10-22)


### Bug Fixes

* **runner:** address review findings on the verification write-back ([8bd9109](https://github.com/doc-detective/doc-detective/commit/8bd91093e86b6621612eb092f994f0d7257c3546))
* **runner:** clean up the temp file when an atomic write fails partway ([3c26717](https://github.com/doc-detective/doc-detective/commit/3c26717984d2f8c7415c122acca6f69d2ae6faa2))
* **runner:** one badge per statement line; escape the BOM in FRONT_MATTER ([0e55205](https://github.com/doc-detective/doc-detective/commit/0e55205e6d9c13599613bffeec6fcafa3fa80b18))
* **runner:** pass a routed check only if every visit passed ([faae5da](https://github.com/doc-detective/doc-detective/commit/faae5da7cb1c54ba9c893e5cac878a837abb4684))

# [4.41.0-last-verified-on.3](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.2...v4.41.0-last-verified-on.3) (2026-10-22)


### Bug Fixes

* **runner:** cut every statement out of a pin, matching manni 0101 ([7f951ad](https://github.com/doc-detective/doc-detective/commit/7f951ad3a3a3cd19defd533d17f3aa2ad8076ce5)), closes [hawkeyexl/manni#233](https://github.com/hawkeyexl/manni/issues/233)

# [4.41.0-last-verified-on.2](https://github.com/doc-detective/doc-detective/compare/v4.41.0-last-verified-on.1...v4.41.0-last-verified-on.2) (2026-10-22)


### Bug Fixes

* **runner:** collapse stale multi-line comment block in core/index.ts ([97c0864](https://github.com/doc-detective/doc-detective/commit/97c0864efdc55f7f1b0b1e0150d94e7c53133f27))
* **runner:** place badges before pinning meta statements ([10fd32c](https://github.com/doc-detective/doc-detective/commit/10fd32cfadde0fc863fe114d3b0dc99df23da525))
* **runner:** restore the escapes in the badge-line patterns ([630e82d](https://github.com/doc-detective/doc-detective/commit/630e82dedc77ae5ee4bf128a81a72a4d1706c12b))
* **runner:** tighten badge/location schema, drop multi-line comment blocks ([3a9df19](https://github.com/doc-detective/doc-detective/commit/3a9df193fe5eaa266819aa79fc0e4824ff174c99))


### Features

* **runner:** anchor "Last verified" badges to inline tests, no id required ([c0a020e](https://github.com/doc-detective/doc-detective/commit/c0a020e78606d107c9de0578b630d9ccc46f093e)), closes [#417](https://github.com/doc-detective/doc-detective/issues/417)

# [4.41.0-last-verified-on.1](https://github.com/doc-detective/doc-detective/compare/v4.40.6...v4.41.0-last-verified-on.1) (2026-10-22)


### Features

* **runner:** write "Last Verified On" dates back into source docs ([cf288fc](https://github.com/doc-detective/doc-detective/commit/cf288fc79152120b9b208e670d6282556a7ebdc6))
* **runner:** write verification results in manni's shared keys ([340b506](https://github.com/doc-detective/doc-detective/commit/340b506ab56de9459fc5830880774458abadde9e)), closes [hawkeyexl/manni#222](https://github.com/hawkeyexl/manni/issues/222) [hawkeyexl/manni#223](https://github.com/hawkeyexl/manni/issues/223)

## [4.40.6](https://github.com/doc-detective/doc-detective/compare/v4.40.5...v4.40.6) (2026-10-17)


### Bug Fixes

* **android:** keep the process alive through the SDK retry backoff ([#760](https://github.com/doc-detective/doc-detective/issues/760)) ([307bb37](https://github.com/doc-detective/doc-detective/commit/307bb37eb25d20929b94d49e1a8f3ab67bb071dd)), closes [#754](https://github.com/doc-detective/doc-detective/issues/754)


### Performance Improvements

* **appium:** opt-in Appium server reuse across runTests calls ([#746](https://github.com/doc-detective/doc-detective/issues/746)) ([07343a3](https://github.com/doc-detective/doc-detective/commit/07343a3d4d0bc95f5f80e52ab578fb1e062227a6))
* **appium:** poll Appium readiness every 50ms at runner call sites ([089007a](https://github.com/doc-detective/doc-detective/commit/089007aeaa8b0f74c352445634e6168ecedb0b5e))
* **debug:** evict the tool-probe memo entry when the probe set rejects ([9d448e0](https://github.com/doc-detective/doc-detective/commit/9d448e0e2e82bb12f75300c9584464f7692defa2))
* **debug:** memoize spawned tool-version probes per process ([918a434](https://github.com/doc-detective/doc-detective/commit/918a43456e603b8653e454d4f332a8e946a32883))
* **find:** per-element existence check and narrower aria regex scan ([#761](https://github.com/doc-detective/doc-detective/issues/761)) ([a9f76d1](https://github.com/doc-detective/doc-detective/commit/a9f76d1977ecead863e84503789a82df9b4b90d4)), closes [#750](https://github.com/doc-detective/doc-detective/issues/750) [#757](https://github.com/doc-detective/doc-detective/issues/757)

## [4.40.5](https://github.com/doc-detective/doc-detective/compare/v4.40.4...v4.40.5) (2026-10-16)


### Bug Fixes

* decide API dispatch from the effective config ([93bc793](https://github.com/doc-detective/doc-detective/commit/93bc79383cb205692859c5aedff8cd8021b2d097))
* one telemetry warm-up at a time; gate deferred detection on willRunViaApi ([1277aa9](https://github.com/doc-detective/doc-detective/commit/1277aa9b7750ce85b1c560574b794d70502bcfa0))
* **telemetry:** a telem.js load failure never fails a run ([1f33999](https://github.com/doc-detective/doc-detective/commit/1f33999d19f3f84773fe47489f9c5ff875070da2))
* **telemetry:** cancel the warm-up on every runTests exit that sends nothing ([c1cddd4](https://github.com/doc-detective/doc-detective/commit/c1cddd4d904db7c7f7f36635e918a0943dc13c2e))
* **telemetry:** honor the effective config's opt-out before any PostHog contact ([18ce522](https://github.com/doc-detective/doc-detective/commit/18ce5223ebc1a50a15a2b35deb832053d6b2791a))
* **telemetry:** no warm-up on dry runs; a cancelled warm-up never delays a send ([a01ff3e](https://github.com/doc-detective/doc-detective/commit/a01ff3eb26fe55998f3141a7691ce19c072a4f8f))


### Performance Improvements

* load yaml, axios, and posthog-node at first use ([0353fc0](https://github.com/doc-detective/doc-detective/commit/0353fc0513eeec6aaa5c01dbd72dc9fbb16416f5))
* skip browser detection for runs that can't use it ([0dca8ff](https://github.com/doc-detective/doc-detective/commit/0dca8ff39ce0e804ade7e6acd4bfd59d189aca69))
* **telemetry:** warm the PostHog connection during the run ([a77534c](https://github.com/doc-detective/doc-detective/commit/a77534cf6664dcfdb98349ad8433aff63fab3c98))

## [4.40.4](https://github.com/doc-detective/doc-detective/compare/v4.40.3...v4.40.4) (2026-10-16)


### Bug Fixes

* **find:** honor a matching selector first in shorthand find ([cb8992c](https://github.com/doc-detective/doc-detective/commit/cb8992c40760389a305fd57764b9e9928a2664da))
* **find:** keep text-first precedence for shorthand find ([df25bec](https://github.com/doc-detective/doc-detective/commit/df25bec5f77b4a0e4577138ae245eeec2c1a612e))
* **find:** make regex find linear and poll instead of sleeping ([e53b4b2](https://github.com/doc-detective/doc-detective/commit/e53b4b2388b2259a35c2325ac4f8076dad782596))
* **find:** quote shorthand id/testid lookups as XPath literals ([5918de5](https://github.com/doc-detective/doc-detective/commit/5918de5c45333412d1b84bdc54a76d400518fd0c))
* **find:** re-check higher regex scans before accepting a lower hit ([4497fd8](https://github.com/doc-detective/doc-detective/commit/4497fd88b0f6246c4d10ffe331c41a7a3a7348dc)), closes [div#messages](https://github.com/div/issues/messages)
* **find:** stop shorthand find/click from waiting out the full timeout ([fb287fb](https://github.com/doc-detective/doc-detective/commit/fb287fb48db0c72c8e55788753123dbc784dac58))


### Performance Improvements

* **common:** precompile validators with Ajv standalone code ([55ad52e](https://github.com/doc-detective/doc-detective/commit/55ad52e00ab1376f1bf971078fd86502caffb304))
* **detect:** dedup qualified input files with a Set ([def7827](https://github.com/doc-detective/doc-detective/commit/def7827e5330b6711557dd0c184fd9eb41d43564))
* **detect:** log the detected-spec dump at debug, not info ([62c4b84](https://github.com/doc-detective/doc-detective/commit/62c4b840287d243f9d5ae07b0c6adfdce63d03d9))
* **runCode:** resolve relative PATH entries against cwd in the node check ([29f7b6c](https://github.com/doc-detective/doc-detective/commit/29f7b6cc33ac47cfeea6c71380e15a4878e02e5f))
* **runCode:** skip the node --version probe when PATH's node is this node ([fc24077](https://github.com/doc-detective/doc-detective/commit/fc24077ae76208beaf59301e8e2e248211d11ab8))
* **runner:** prefetch webdriverio and sharp while Appium boots ([944b4d0](https://github.com/doc-detective/doc-detective/commit/944b4d0458d9b0c4292a18832aa86d497226b556))
* **windows-bash:** find git on PATH in-process instead of where.exe ([7a305dc](https://github.com/doc-detective/doc-detective/commit/7a305dc4bc4f6dad0b46af00a9fa8cb53463fd91))
* **windows-bash:** match where.exe with PATHEXT unset; pin bare-name parity ([8eded48](https://github.com/doc-detective/doc-detective/commit/8eded487687a3d7c958a349d5682138b60a1b115))

## [4.40.3](https://github.com/doc-detective/doc-detective/compare/v4.40.2...v4.40.3) (2026-10-16)


### Bug Fixes

* **browsers:** launch the browser build installed.json records ([709150a](https://github.com/doc-detective/doc-detective/commit/709150a225818981f8fe0de20948fafd8bb50f9e))
* **retries:** don't retry a context as unnavigated when it never ran a goTo ([7a1786a](https://github.com/doc-detective/doc-detective/commit/7a1786a2670723939c3dc027f85715296f615b22))

## [4.40.2](https://github.com/doc-detective/doc-detective/compare/v4.40.1...v4.40.2) (2026-10-15)


### Bug Fixes

* **appium:** report retried session starts ([9d2dfe0](https://github.com/doc-detective/doc-detective/commit/9d2dfe05e2cda84566c5ee700a156c99503ef8b5))
* **ios:** address review findings on the server pool and WDA launch ([377acc0](https://github.com/doc-detective/doc-detective/commit/377acc0707c73292326535bb86de2d27c18175d6))
* **ios:** decide app-server reuse at teardown, not over HTTP ([56be1f8](https://github.com/doc-detective/doc-detective/commit/56be1f8d855736819f96edce81c835a9db19b726))
* **ios:** keep possibly-open sessions' servers out of the pool ([5533908](https://github.com/doc-detective/doc-detective/commit/553390890d5f6bb2f20b7d99dd47e825c60c41ab)), closes [#733](https://github.com/doc-detective/doc-detective/issues/733)
* **ios:** make a pooled server's release idempotent ([6080c06](https://github.com/doc-detective/doc-detective/commit/6080c06bc62efd54944a3f478df12599f50b39b0)), closes [#733](https://github.com/doc-detective/doc-detective/issues/733)
* **ios:** use the direct WDA launch only on a known iOS 17+ simulator ([0f22414](https://github.com/doc-detective/doc-detective/commit/0f224145179527c239e6c560d6df715580c41467)), closes [#733](https://github.com/doc-detective/doc-detective/issues/733)


### Performance Improvements

* **ios:** launch the prebuilt WebDriverAgent without xcodebuild ([402563d](https://github.com/doc-detective/doc-detective/commit/402563db185402f3eaf763033314249183eec5d1))
* **ios:** open the Simulator window before the first session ([6e07a76](https://github.com/doc-detective/doc-detective/commit/6e07a76793ceb41bea09f1f900cde5430e28a4a3))
* **ios:** reuse one Appium server across iOS contexts ([b048285](https://github.com/doc-detective/doc-detective/commit/b048285802d801ed238c28077ba414264eb575c3))
* **ios:** skip the device log capture Doc Detective never reads ([14fd597](https://github.com/doc-detective/doc-detective/commit/14fd5970db72bf06c360c245672eb4ce8156e211))

## [4.40.1](https://github.com/doc-detective/doc-detective/compare/v4.40.0...v4.40.1) (2026-10-14)


### Bug Fixes

* **appium:** fall back to load-all on a stale manifest; restrict getRunner ([6919fd7](https://github.com/doc-detective/doc-detective/commit/6919fd708e9ebbd597c9b0a853eefd3c640222c6))
* **appium:** match the manifest's driver entry exactly before --use-drivers ([ec08572](https://github.com/doc-detective/doc-detective/commit/ec08572bc4d866f20ee378d81f1221ee4e9b37c5))


### Performance Improvements

* **appium:** load only the drivers each Appium server needs ([5ddbb94](https://github.com/doc-detective/doc-detective/commit/5ddbb945efb09377b494b5801f2c198c6fa66183))

# [4.40.0](https://github.com/doc-detective/doc-detective/compare/v4.39.1...v4.40.0) (2026-10-14)


### Bug Fixes

* **android:** bake helpers only when both helper packages have APKs ([a14cb48](https://github.com/doc-detective/doc-detective/commit/a14cb4871168e048d3e41c42f24a78b3382067c6))
* **android:** log snapshot housekeeping failures instead of aborting or hiding them ([8fe9ff9](https://github.com/doc-detective/doc-detective/commit/8fe9ff9319609ff5eacaef1177012ec5053ca647))
* **android:** record the baked driver version only after every helper installs ([ca69765](https://github.com/doc-detective/doc-detective/commit/ca697655ce7c08a751052695f09ffb1b5cb4b942))


### Features

* **android:** bake Appium's helpers into the clean snapshot ([8114232](https://github.com/doc-detective/doc-detective/commit/81142327ca76be0edfa3f2cf6486c9b58e88ed67))

## [4.39.1](https://github.com/doc-detective/doc-detective/compare/v4.39.0...v4.39.1) (2026-10-13)


### Bug Fixes

* **android:** flush the guest before shutting an emulator down ([09c6f5f](https://github.com/doc-detective/doc-detective/commit/09c6f5fff87e8d4eb515d92ff2bf6cb0fa1c574a))

# [4.39.0](https://github.com/doc-detective/doc-detective/compare/v4.38.10...v4.39.0) (2026-10-12)


### Bug Fixes

* **android:** always release emulator pipes and log unsaved snapshots ([cf11c87](https://github.com/doc-detective/doc-detective/commit/cf11c87223d760dfdce38a67b28059fe4c96316c))
* **android:** delete the clean snapshot through the console before re-saving it ([70193fe](https://github.com/doc-detective/doc-detective/commit/70193fe1f3dfd3e45d32fa0c83b2c121671962e5))
* **android:** don't wait 30s on an emulator a signal already ended ([d1322a9](https://github.com/doc-detective/doc-detective/commit/d1322a9671f82be77cc4524669d44b9f6f266472))
* **android:** honor --dry-run on reset, shut emulators down concurrently ([738200b](https://github.com/doc-detective/doc-detective/commit/738200b3096a0a30f0f8804c7159b3849339963c))
* **android:** report a clean-snapshot save the console didn't confirm ([c363cdc](https://github.com/doc-detective/doc-detective/commit/c363cdc71f32adb2a1b268713aa2b392d493a81b))
* **android:** report per-AVD reset failures and release pipes on boot timeout ([2fbe815](https://github.com/doc-detective/doc-detective/commit/2fbe8155378786e258a4c18d61374e77a331cebb))
* **android:** save the clean snapshot only after a confirmed delete ([84fe2c2](https://github.com/doc-detective/doc-detective/commit/84fe2c251b81e6d747d03977d8f076c6b36c7574))
* **android:** self-heal bad snapshots and shut emulators down gracefully ([808a403](https://github.com/doc-detective/doc-detective/commit/808a403c844328cb714f713006af8dbb494c96b0))


### Features

* **android:** boot managed emulators from a clean snapshot ([c997527](https://github.com/doc-detective/doc-detective/commit/c9975279862618b0d5dfbe653643080267b2e714))

## [4.38.10](https://github.com/doc-detective/doc-detective/compare/v4.38.9...v4.38.10) (2026-10-11)


### Bug Fixes

* **appium:** home every Appium server in the runtime cache ([0531667](https://github.com/doc-detective/doc-detective/commit/053166705a365f40feb42683c3bdb33d0d125c90))

## [4.38.9](https://github.com/doc-detective/doc-detective/compare/v4.38.8...v4.38.9) (2026-10-11)


### Bug Fixes

* **firefox:** assign a unique geckodriver port per session ([80fecb6](https://github.com/doc-detective/doc-detective/commit/80fecb6956130115f512c3f4a709836f0df339dc))

## [4.38.8](https://github.com/doc-detective/doc-detective/compare/v4.38.7...v4.38.8) (2026-10-11)


### Bug Fixes

* **common:** fail type generation on a stale json-schema-to-typescript, and guard schema/type drift in CI ([#734](https://github.com/doc-detective/doc-detective/issues/734)) ([d2ea0f7](https://github.com/doc-detective/doc-detective/commit/d2ea0f721a18224c0c1d4cc6a28aaa1996ac0563)), closes [#724](https://github.com/doc-detective/doc-detective/issues/724) [#732](https://github.com/doc-detective/doc-detective/issues/732)
* **runtime:** default the install cache to ~/.doc-detective ([1bf2f6a](https://github.com/doc-detective/doc-detective/commit/1bf2f6a3443ef081221366518cf79d315c99acf0))

## [4.38.7](https://github.com/doc-detective/doc-detective/compare/v4.38.6...v4.38.7) (2026-10-10)


### Bug Fixes

* **common:** validate against $ref-intact schemas, compiled lazily ([e264dd0](https://github.com/doc-detective/doc-detective/commit/e264dd0046e02f3d80de047beae987bf2156e0be))

## [4.38.6](https://github.com/doc-detective/doc-detective/compare/v4.38.5...v4.38.6) (2026-10-01)


### Bug Fixes

* **core:** strip credentials from redacted URLs ([0220386](https://github.com/doc-detective/doc-detective/commit/02203864250975eeaa406b4a1892e3830c1f3d71)), closes [#727](https://github.com/doc-detective/doc-detective/issues/727)
* **core:** verify getRunner navigations left the blank document ([f65ec08](https://github.com/doc-detective/doc-detective/commit/f65ec0815c15b4988413e9cd3fc88e5c1ab5923a))

## [4.38.5](https://github.com/doc-detective/doc-detective/compare/v4.38.4...v4.38.5) (2026-09-30)


### Bug Fixes

* **validate:** silence Ajv console logging ([a9423fa](https://github.com/doc-detective/doc-detective/commit/a9423fadc8251d98e96619be56e27481ac8be605))

## [4.38.4](https://github.com/doc-detective/doc-detective/compare/v4.38.3...v4.38.4) (2026-09-05)


### Bug Fixes

* **browsers:** make Firefox usable in the container image ([#715](https://github.com/doc-detective/doc-detective/issues/715)) ([dea9942](https://github.com/doc-detective/doc-detective/commit/dea99428b1eef1f51df94ead28e4ff7f668dc3be)), closes [#714](https://github.com/doc-detective/doc-detective/issues/714)

## [4.38.3](https://github.com/doc-detective/doc-detective/compare/v4.38.2...v4.38.3) (2026-09-05)


### Bug Fixes

* **runtime:** never execute a foreign-architecture driver binary ([#714](https://github.com/doc-detective/doc-detective/issues/714)) ([7059c6d](https://github.com/doc-detective/doc-detective/commit/7059c6deea81e1d44b8b8584f8f312f7b904fec2))

## [4.38.2](https://github.com/doc-detective/doc-detective/compare/v4.38.1...v4.38.2) (2026-09-04)


### Bug Fixes

* **engines:** align the node floor with the dependency tree ([#710](https://github.com/doc-detective/doc-detective/issues/710)) ([81e2e1c](https://github.com/doc-detective/doc-detective/commit/81e2e1ce13362eb5f4966797c5de8f69d2247bfb))

## [4.38.1](https://github.com/doc-detective/doc-detective/compare/v4.38.0...v4.38.1) (2026-08-13)


### Bug Fixes

* **release:** verify the root lockfile as the last prepare step ([#707](https://github.com/doc-detective/doc-detective/issues/707)) ([c8aab4b](https://github.com/doc-detective/doc-detective/commit/c8aab4b55386dd51e2adeddb0e1374b6db664ec8)), closes [#705](https://github.com/doc-detective/doc-detective/issues/705) [#702](https://github.com/doc-detective/doc-detective/issues/702) [#702](https://github.com/doc-detective/doc-detective/issues/702)

# [4.38.0](https://github.com/doc-detective/doc-detective/compare/v4.37.5...v4.38.0) (2026-08-11)


### Features

* **reporters:** add junit and markdown reporters ([#702](https://github.com/doc-detective/doc-detective/issues/702)) ([f6dc3b2](https://github.com/doc-detective/doc-detective/commit/f6dc3b22b9a88ac5c6c83d944276ea77ddf548e5)), closes [#683](https://github.com/doc-detective/doc-detective/issues/683) [#684](https://github.com/doc-detective/doc-detective/issues/684)

## [4.37.5](https://github.com/doc-detective/doc-detective/compare/v4.37.4...v4.37.5) (2026-08-11)


### Bug Fixes

* **release:** rebuild the common lockfile and reconcile the root one during prepare ([#704](https://github.com/doc-detective/doc-detective/issues/704)) ([5155306](https://github.com/doc-detective/doc-detective/commit/5155306df71e7b41d65d06530abe9f2be39649ab)), closes [#705](https://github.com/doc-detective/doc-detective/issues/705)

## [4.37.4](https://github.com/doc-detective/doc-detective/compare/v4.37.3...v4.37.4) (2026-08-10)


### Bug Fixes

* **lsp:** import the vscode-languageserver v10 ./node subpath ([#703](https://github.com/doc-detective/doc-detective/issues/703)) ([b887754](https://github.com/doc-detective/doc-detective/commit/b887754d702f76a13c85445cc541263acb2091e2))

## [4.37.3](https://github.com/doc-detective/doc-detective/compare/v4.37.2...v4.37.3) (2026-08-05)


### Bug Fixes

* **goTo:** fail when the browser never left its initial blank document ([#695](https://github.com/doc-detective/doc-detective/issues/695)) ([f1444ad](https://github.com/doc-detective/doc-detective/commit/f1444adac0c79193c8b0d7e01bb7642e19fbcadf))

## [4.37.2](https://github.com/doc-detective/doc-detective/compare/v4.37.1...v4.37.2) (2026-08-04)


### Bug Fixes

* **surfaces:** honor timeout 0 and stop deleting unadjudicated surfaces ([#697](https://github.com/doc-detective/doc-detective/issues/697)) ([8a4a8dc](https://github.com/doc-detective/doc-detective/commit/8a4a8dcd0f97b6167600df4cb3e3d6fc0ac91243))

## [4.37.1](https://github.com/doc-detective/doc-detective/compare/v4.37.0...v4.37.1) (2026-07-29)


### Bug Fixes

* **platform:** resolve symlinks in the runner bin entry guard ([#698](https://github.com/doc-detective/doc-detective/issues/698)) ([851f2c5](https://github.com/doc-detective/doc-detective/commit/851f2c536cbf2b9fae0837117244f100ed7fb165))

# [4.37.0](https://github.com/doc-detective/doc-detective/compare/v4.36.0...v4.37.0) (2026-07-26)


### Bug Fixes

* **core:** retry a context that FAILs on its initial blank document ([#687](https://github.com/doc-detective/doc-detective/issues/687)) ([9e21386](https://github.com/doc-detective/doc-detective/commit/9e21386bc5db2abde15fc82718180d6ae2f9092e))
* **schema:** declare find's moveTo default as false, matching the runtime ([#689](https://github.com/doc-detective/doc-detective/issues/689)) ([4fa5bb6](https://github.com/doc-detective/doc-detective/commit/4fa5bb6ba31dbd4bb3841e0d92ee12a584e17b2f)), closes [#175](https://github.com/doc-detective/doc-detective/issues/175) [#170](https://github.com/doc-detective/doc-detective/issues/170)


### Features

* **annotate:** configurable timeout on annotation element targets ([#688](https://github.com/doc-detective/doc-detective/issues/688)) ([ba823f3](https://github.com/doc-detective/doc-detective/commit/ba823f3a588cd8518c2b65ac81bd44f8b5f51816)), closes [#679](https://github.com/doc-detective/doc-detective/issues/679)
* **cli:** add --exit-on-fail gate for non-zero exit on spec failures ([#675](https://github.com/doc-detective/doc-detective/issues/675)) ([3376b33](https://github.com/doc-detective/doc-detective/commit/3376b330129a1d9a8aecfd7e58a648e2d475e12d))
* **core:** record durationMs on every report node ([#686](https://github.com/doc-detective/doc-detective/issues/686)) ([b98d045](https://github.com/doc-detective/doc-detective/commit/b98d045dda56a0cca599c091f63c3736bc2c9541)), closes [#683](https://github.com/doc-detective/doc-detective/issues/683)
* **core:** retry a context on a fresh session when its session dies or page breaks mid-run ([#680](https://github.com/doc-detective/doc-detective/issues/680)) ([9131e34](https://github.com/doc-detective/doc-detective/commit/9131e34527e62150fc70af03f244f358cbeb26b9)), closes [#675](https://github.com/doc-detective/doc-detective/issues/675) [#677](https://github.com/doc-detective/doc-detective/issues/677) [#678](https://github.com/doc-detective/doc-detective/issues/678)

# [4.36.0](https://github.com/doc-detective/doc-detective/compare/v4.35.0...v4.36.0) (2026-07-19)


### Features

* **core:** route surface-less steps to the active surface across all surface kinds ([#672](https://github.com/doc-detective/doc-detective/issues/672)) ([f7f13e7](https://github.com/doc-detective/doc-detective/commit/f7f13e7123bfba015aa6939f5c11e9bfc0d9c412)), closes [#671](https://github.com/doc-detective/doc-detective/issues/671)

# [4.35.0](https://github.com/doc-detective/doc-detective/compare/v4.34.0...v4.35.0) (2026-07-17)


### Features

* **annotate:** persistent annotations for recordings ([#666](https://github.com/doc-detective/doc-detective/issues/666)) ([60e8f7f](https://github.com/doc-detective/doc-detective/commit/60e8f7f80019b2994cb2855bc735aa91c06d1551)), closes [#662](https://github.com/doc-detective/doc-detective/issues/662)
* **hints:** recommend mobile platforms when a browser floors a viewport ([#657](https://github.com/doc-detective/doc-detective/issues/657)) ([7121df3](https://github.com/doc-detective/doc-detective/commit/7121df33ab369e97799cd02aba5387a8d97bcd86))
* **screenshot:** declarative screenshot annotations ([978eeef](https://github.com/doc-detective/doc-detective/commit/978eeef8cb41e56101de39d8251fe578f75b5b98))

# [4.34.0](https://github.com/doc-detective/doc-detective/compare/v4.33.0...v4.34.0) (2026-07-17)


### Bug Fixes

* **record:** don't let a failed promote mask a verify FAIL ([3db1a84](https://github.com/doc-detective/doc-detective/commit/3db1a8428bb9924705f20e6efd95c50f087fa1bf))
* **record:** don't let verify guards report verdicts without evidence ([b753a71](https://github.com/doc-detective/doc-detective/commit/b753a7184f4c128ee7544b0d49fe60edf06d1da2))


### Features

* **record:** structural verify guards for the produced video ([7dc8205](https://github.com/doc-detective/doc-detective/commit/7dc8205ea6c875a5f506c3c7b335791ab4e9693b))

# [4.33.0](https://github.com/doc-detective/doc-detective/compare/v4.32.0...v4.33.0) (2026-07-17)


### Bug Fixes

* **hints:** correct refreshStaleRecording URL (drop spurious get-started/ segment) ([2391e3d](https://github.com/doc-detective/doc-detective/commit/2391e3d503fc4d8bc1cf5151855927202d586aa2))
* **record:** address review — multi-session checkpoints, seed safety, ADR accuracy ([28d92bf](https://github.com/doc-detective/doc-detective/commit/28d92bf74d4eadf6d69adfd52b61318aca857b61)), closes [#655](https://github.com/doc-detective/doc-detective/issues/655) [#656](https://github.com/doc-detective/doc-detective/issues/656)
* **record:** harden checkpoint capture and reporting after review ([e14d6d9](https://github.com/doc-detective/doc-detective/commit/e14d6d9d3efb949966bd308adfc2fb75cb1f648c))
* **record:** harden span verdicts and promote after review ([3f37bb7](https://github.com/doc-detective/doc-detective/commit/3f37bb76e726d6879a6bc1f62a0a82c27df9c609))
* **record:** isolate browser recordings per process, not just per context ([54c1c7b](https://github.com/doc-detective/doc-detective/commit/54c1c7ba6e24dac054f693f315d29e86e1c395a4))
* **record:** keep comparing checkpoints when the capture is skipped ([1ef9996](https://github.com/doc-detective/doc-detective/commit/1ef999612ec0306efbe163ed7e89102e018eaa48))
* **record:** report promote failures honestly in aboveVariation spans ([0c4f1d5](https://github.com/doc-detective/doc-detective/commit/0c4f1d562a401e7b087295dc1bfcf97b1b6df1fc)), closes [#651](https://github.com/doc-detective/doc-detective/issues/651)
* **schema:** gate the screenshot path on its extension, not its charset ([30738d2](https://github.com/doc-detective/doc-detective/commit/30738d2a05c69a82e30fa311993601e42ab8aa08))


### Features

* **record:** checkpoint config schema and shared artifact naming ([26be0a7](https://github.com/doc-detective/doc-detective/commit/26be0a76848718e02a2aa2c11e29026f8a64069e))
* **record:** checkpoint screenshots for recording spans ([5a4d3fe](https://github.com/doc-detective/doc-detective/commit/5a4d3fe17681bc06ec3b58c9445068064b38bfb4))
* **record:** overwrite aboveVariation and headless staleness detection ([9661147](https://github.com/doc-detective/doc-detective/commit/96611474e6ea9d6f2d9b75bba3d01313d27b4c3c))

# [4.32.0](https://github.com/doc-detective/doc-detective/compare/v4.31.0...v4.32.0) (2026-07-17)


### Bug Fixes

* **record:** clear the metadata probe's watchdog timer on completion ([fd3798b](https://github.com/doc-detective/doc-detective/commit/fd3798bf36dae4915f6cbc4ae487227bc01a82df))


### Features

* **record:** report recording metadata outputs from stopRecord ([0fd79c7](https://github.com/doc-detective/doc-detective/commit/0fd79c7d56a78fa93c11ae0b62d901fb8811e863))

# [4.31.0](https://github.com/doc-detective/doc-detective/compare/v4.30.0...v4.31.0) (2026-07-16)


### Features

* surface true viewport & screenshot dimensions when a browser floors a request ([#644](https://github.com/doc-detective/doc-detective/issues/644)) ([48dc75e](https://github.com/doc-detective/doc-detective/commit/48dc75e7f4cc826f2e8e94a665dffcfb3f7bd779))

# [4.30.0](https://github.com/doc-detective/doc-detective/compare/v4.29.1...v4.30.0) (2026-07-15)


### Features

* **lsp:** Doc Detective language server (DSL/LSP) ([#641](https://github.com/doc-detective/doc-detective/issues/641)) ([346f3be](https://github.com/doc-detective/doc-detective/commit/346f3bef2cda75fd22726027aaf156f85bdf5918))


### Performance Improvements

* **core:** in-memory screenshot pipeline (phase 4) ([#639](https://github.com/doc-detective/doc-detective/issues/639)) ([dee71b2](https://github.com/doc-detective/doc-detective/commit/dee71b29256e226ad89bad0279ed4ad32a00e522))

## [4.29.1](https://github.com/doc-detective/doc-detective/compare/v4.29.0...v4.29.1) (2026-07-15)


### Bug Fixes

* **core:** default log level to info so 2-arg calls stop dropping messages ([#633](https://github.com/doc-detective/doc-detective/issues/633)) ([c07a893](https://github.com/doc-detective/doc-detective/commit/c07a89301d8aa322e9a61adb83744d181b131999)), closes [src/utils.ts#log](https://github.com/src/utils.ts/issues/log)
* **core:** match find elementText against whole element text ([#634](https://github.com/doc-detective/doc-detective/issues/634)) ([f2173b2](https://github.com/doc-detective/doc-detective/commit/f2173b2944d2daf87645396c94fe728b018b1140))


### Performance Improvements

* **core:** resolution & validation efficiency (phase 3) ([#638](https://github.com/doc-detective/doc-detective/issues/638)) ([78c9986](https://github.com/doc-detective/doc-detective/commit/78c99868d79542f71b9f6fcaba06ef026ebf3a5f))
* **core:** startup-path latency removal (phase 2) ([#635](https://github.com/doc-detective/doc-detective/issues/635)) ([ecb27ea](https://github.com/doc-detective/doc-detective/commit/ecb27eaaf59bdf24cd63fdd2933925277a04c0d5))

# [4.29.0](https://github.com/doc-detective/doc-detective/compare/v4.28.0...v4.29.0) (2026-07-14)


### Features

* **core:** inline always-on warm phase (resolve → warm → run → sweep) ([#628](https://github.com/doc-detective/doc-detective/issues/628)) ([e5a9449](https://github.com/doc-detective/doc-detective/commit/e5a94498d54482507e0b0505a088d0f112630db2))


### Performance Improvements

* **core:** eliminate per-run/step/file waste (phase 1) ([#632](https://github.com/doc-detective/doc-detective/issues/632)) ([12a2312](https://github.com/doc-detective/doc-detective/commit/12a2312e8264b299b7cbe180c03b0a7c696cd5be))

# [4.28.0](https://github.com/doc-detective/doc-detective/compare/v4.27.0...v4.28.0) (2026-07-14)


### Bug Fixes

* **container:** align smoke-test fixture with runShell's bash default ([#624](https://github.com/doc-detective/doc-detective/issues/624)) ([e7aaf1c](https://github.com/doc-detective/doc-detective/commit/e7aaf1c35ef750b27abe51e8ecca50ef4c72ccd9)), closes [#610](https://github.com/doc-detective/doc-detective/issues/610)


### Features

* **ios:** managed WebDriverAgent prebuild in install ios, auto-consumed by sessions ([#626](https://github.com/doc-detective/doc-detective/issues/626)) ([52a96a3](https://github.com/doc-detective/doc-detective/commit/52a96a32949fd4fd4f2cdb3733eacc8b32ecf8fd))

# [4.27.0](https://github.com/doc-detective/doc-detective/compare/v4.26.8...v4.27.0) (2026-07-13)


### Bug Fixes

* **runtime:** make browser/driver install best-effort like BEST_EFFORT_NPM_DEPS ([#611](https://github.com/doc-detective/doc-detective/issues/611)) ([f2a0ea8](https://github.com/doc-detective/doc-detective/commit/f2a0ea833967173d09cb106254332bf5937a6f28))


### Features

* **runShell:** add shell parameter with cross-platform bash default ([#610](https://github.com/doc-detective/doc-detective/issues/610)) ([7aad08d](https://github.com/doc-detective/doc-detective/commit/7aad08d822999cafc009f363f14846d1a36476a4))

## [4.26.8](https://github.com/doc-detective/doc-detective/compare/v4.26.7...v4.26.8) (2026-07-12)


### Bug Fixes

* **expressions:** quote bare words inside a oneOf array literal ([#609](https://github.com/doc-detective/doc-detective/issues/609)) ([34ce367](https://github.com/doc-detective/doc-detective/commit/34ce3678662b0d481eb22eeeaaeb6a720c95b1c8)), closes [#585](https://github.com/doc-detective/doc-detective/issues/585)

## [4.26.7](https://github.com/doc-detective/doc-detective/compare/v4.26.6...v4.26.7) (2026-07-12)


### Bug Fixes

* **files:** resolve string-shorthand screenshot/record paths via relativePathBase ([#604](https://github.com/doc-detective/doc-detective/issues/604)) ([fa41a71](https://github.com/doc-detective/doc-detective/commit/fa41a711d5b80cf4b176d562af489fe50e1e9b1c))
* **httpRequest:** stop implicitly asserting a JSON-object response body ([#607](https://github.com/doc-detective/doc-detective/issues/607)) ([eb99a88](https://github.com/doc-detective/doc-detective/commit/eb99a88b4e379782853dfcd9c8afc1305ed9ea4b)), closes [#576](https://github.com/doc-detective/doc-detective/issues/576)

## [4.26.6](https://github.com/doc-detective/doc-detective/compare/v4.26.5...v4.26.6) (2026-07-11)


### Bug Fixes

* **runtime:** return null instead of throwing on an unusable cacheDir ([#596](https://github.com/doc-detective/doc-detective/issues/596)) ([5df3400](https://github.com/doc-detective/doc-detective/commit/5df3400a787f8b768b3fdd42e75479dd32e693a7))

## [4.26.5](https://github.com/doc-detective/doc-detective/compare/v4.26.4...v4.26.5) (2026-07-10)


### Bug Fixes

* **detect:** stop dropping legacy v2 inline steps ([#595](https://github.com/doc-detective/doc-detective/issues/595)) ([115985c](https://github.com/doc-detective/doc-detective/commit/115985ce6ca5c3321150fc717319f39a3f32bcd0))

## [4.26.4](https://github.com/doc-detective/doc-detective/compare/v4.26.3...v4.26.4) (2026-07-10)


### Bug Fixes

* **core:** process-surface teardown is best-effort and always deregisters ([#599](https://github.com/doc-detective/doc-detective/issues/599)) ([3b108c5](https://github.com/doc-detective/doc-detective/commit/3b108c5e614ad8a7d2fbd51b320b7cfe28aaaa1a))
* **core:** retry process-surface init crash under concurrent startup ([#547](https://github.com/doc-detective/doc-detective/issues/547)) ([c65d8c3](https://github.com/doc-detective/doc-detective/commit/c65d8c396bb3424647bd1c972da0cfdd7e958ee1)), closes [#532](https://github.com/doc-detective/doc-detective/issues/532)
* **core:** settle device web element tree after goTo before find ([#545](https://github.com/doc-detective/doc-detective/issues/545)) ([657daa3](https://github.com/doc-detective/doc-detective/commit/657daa31d710af05483f3c5284495820b9c81751)), closes [#547](https://github.com/doc-detective/doc-detective/issues/547)

## [4.26.3](https://github.com/doc-detective/doc-detective/compare/v4.26.2...v4.26.3) (2026-07-10)


### Bug Fixes

* **ci:** stop docker-build.yml app-image jobs from skipping on release chain ([#579](https://github.com/doc-detective/doc-detective/issues/579)) ([2996204](https://github.com/doc-detective/doc-detective/commit/2996204f147c0d53d5319af9e52c94305e2ed270))

## [4.26.2](https://github.com/doc-detective/doc-detective/compare/v4.26.1...v4.26.2) (2026-07-10)


### Bug Fixes

* **platform:** surface /spec fetch failures in finalize instead of an uncaught crash ([#560](https://github.com/doc-detective/doc-detective/issues/560)) ([46c0235](https://github.com/doc-detective/doc-detective/commit/46c0235e45e917b8435df7bf52c91febea600312))

## [4.26.1](https://github.com/doc-detective/doc-detective/compare/v4.26.0...v4.26.1) (2026-07-08)


### Bug Fixes

* **core:** resolve OpenAPI descriptions at runtime for httpRequest steps ([#550](https://github.com/doc-detective/doc-detective/issues/550)) ([315a62c](https://github.com/doc-detective/doc-detective/commit/315a62c581c92309cb1cd126d8fef77a48689323))
* repair broken goTo/closeSurface action links ([#481](https://github.com/doc-detective/doc-detective/issues/481)) ([beb6d85](https://github.com/doc-detective/doc-detective/commit/beb6d853852273c9f2e55605198cd05f9816f9f7))

# [4.26.0](https://github.com/doc-detective/doc-detective/compare/v4.25.1...v4.26.0) (2026-07-08)


### Bug Fixes

* **core:** retry geckodriver startup crash under concurrent context-starts ([#542](https://github.com/doc-detective/doc-detective/issues/542)) ([24bc220](https://github.com/doc-detective/doc-detective/commit/24bc2208e4b818ce5f23ff8ea3b6e02e0ced529a))


### Features

* **app-surface:** app window selectors on desktop drivers ([#536](https://github.com/doc-detective/doc-detective/issues/536)) ([db4b8f1](https://github.com/doc-detective/doc-detective/commit/db4b8f1762bb0faf877827706aeea252e65308a8)), closes [#537](https://github.com/doc-detective/doc-detective/issues/537) [appium-novawindows-driver#85](https://github.com/appium-novawindows-driver/issues/85)
* **start-surface:** generic + parallel startSurface (multi-surface phase 6) ([#539](https://github.com/doc-detective/doc-detective/issues/539)) ([3e136f7](https://github.com/doc-detective/doc-detective/commit/3e136f7898188283172bc354ba85414ff6fa609a))

## [4.25.1](https://github.com/doc-detective/doc-detective/compare/v4.25.0...v4.25.1) (2026-07-07)


### Bug Fixes

* **core:** assign a unique chromedriver port per browser driver ([#535](https://github.com/doc-detective/doc-detective/issues/535)) ([82033a0](https://github.com/doc-detective/doc-detective/commit/82033a0d4ed30dc88b94023bbd392ffb44e5213d))
* **core:** serialize native app-surface driver contexts under concurrency ([#534](https://github.com/doc-detective/doc-detective/issues/534)) ([65fc563](https://github.com/doc-detective/doc-detective/commit/65fc56365a1898adc41e55ead30a819a50db3075)), closes [#532](https://github.com/doc-detective/doc-detective/issues/532) [#532](https://github.com/doc-detective/doc-detective/issues/532)
* **core:** serialize recording native-app contexts under concurrency ([#538](https://github.com/doc-detective/doc-detective/issues/538)) ([4ab3b72](https://github.com/doc-detective/doc-detective/commit/4ab3b72424006e99b916c60e78e957e6eb88fe1a))

# [4.25.0](https://github.com/doc-detective/doc-detective/compare/v4.24.0...v4.25.0) (2026-07-07)


### Features

* **record:** app window and device recording (native-app phase A7) ([#524](https://github.com/doc-detective/doc-detective/issues/524)) ([c177317](https://github.com/doc-detective/doc-detective/commit/c1773176c6cf386d2329f186571d2a0b93b4cbec))

# [4.24.0](https://github.com/doc-detective/doc-detective/compare/v4.23.0...v4.24.0) (2026-07-07)


### Bug Fixes

* **core:** retry native session creation after client timeout abort ([#526](https://github.com/doc-detective/doc-detective/issues/526)) ([d1fb01a](https://github.com/doc-detective/doc-detective/commit/d1fb01a293e747f2293f06701d9c9b81f694dacc))
* **install:** 9-minute npm-child timeout for bulk runtime installs ([#530](https://github.com/doc-detective/doc-detective/issues/530)) ([b364c19](https://github.com/doc-detective/doc-detective/commit/b364c193d398600b788eca8db3b3a8342fc45a37)), closes [#528](https://github.com/doc-detective/doc-detective/issues/528)
* **runtime:** self-repair transient Android SDK download flakes in installAndroid ([#525](https://github.com/doc-detective/doc-detective/issues/525)) ([cb516ca](https://github.com/doc-detective/doc-detective/commit/cb516cadb284642e4c54ad5d0912479118572adb)), closes [#523](https://github.com/doc-detective/doc-detective/issues/523)
* **runtime:** sweep on-disk managed-dep orphans into the runtime manifest ([#528](https://github.com/doc-detective/doc-detective/issues/528)) ([d625248](https://github.com/doc-detective/doc-detective/commit/d62524862b6c166e93ebf7d52318ad145700191b)), closes [#501](https://github.com/doc-detective/doc-detective/issues/501) [#501](https://github.com/doc-detective/doc-detective/issues/501) [package.json#ddRuntimeDependencies](https://github.com/package.json/issues/ddRuntimeDependencies)


### Features

* **app-surface:** mobile interaction vocabulary (native-app phase A6) ([#517](https://github.com/doc-detective/doc-detective/issues/517)) ([d6e4ef5](https://github.com/doc-detective/doc-detective/commit/d6e4ef59a523dfe706750a5c2dad75854ee465ee)), closes [#submit-button](https://github.com/doc-detective/doc-detective/issues/submit-button) [#reveal-by-selector](https://github.com/doc-detective/doc-detective/issues/reveal-by-selector)

# [4.23.0](https://github.com/doc-detective/doc-detective/compare/v4.22.0...v4.23.0) (2026-07-06)


### Bug Fixes

* **ci:** browser unit tests fail on ubuntu/macOS — APPIUM_HOME anchored at a driverless runtime cache ([#522](https://github.com/doc-detective/doc-detective/issues/522)) ([47e49cc](https://github.com/doc-detective/doc-detective/commit/47e49cc9a32584e7b0294b7f48858d9e2b222553))
* **runtime:** stop JIT installs pruning the runtime cache — the actual [#501](https://github.com/doc-detective/doc-detective/issues/501) ConPTY freeze — and guard the tty spawn path ([#510](https://github.com/doc-detective/doc-detective/issues/510)) ([b5dcfc5](https://github.com/doc-detective/doc-detective/commit/b5dcfc507b51adab00d0865e9122f0f9f6b33af3)), closes [microsoft/node-pty#640](https://github.com/microsoft/node-pty/issues/640) [#532](https://github.com/doc-detective/doc-detective/issues/532)


### Features

* **mobile-web:** mobile browsers on managed devices (native-app phase A5) ([#516](https://github.com/doc-detective/doc-detective/issues/516)) ([33ec6fc](https://github.com/doc-detective/doc-detective/commit/33ec6fc55cf2b496ef65e70cb9e271dfba092c65)), closes [#hosted](https://github.com/doc-detective/doc-detective/issues/hosted)

# [4.22.0](https://github.com/doc-detective/doc-detective/compare/v4.21.0...v4.22.0) (2026-07-06)


### Features

* **app-surface:** managed iOS simulators + executable XCUITest app surfaces (phase A4) ([#512](https://github.com/doc-detective/doc-detective/issues/512)) ([99b55fb](https://github.com/doc-detective/doc-detective/commit/99b55fbde3654e034603727e04fd6d74c899296e)), closes [doc-detective/github-action#73](https://github.com/doc-detective/github-action/issues/73)

# [4.21.0](https://github.com/doc-detective/doc-detective/compare/v4.20.0...v4.21.0) (2026-07-05)


### Features

* **apps:** native Android app surfaces + managed emulators (phase A3) ([cb65d2e](https://github.com/doc-detective/doc-detective/commit/cb65d2ece9e3f5e4e4eeff48739dba2347e26c3c))
* native macOS app surfaces via Mac2 (native-app phase A2) ([#502](https://github.com/doc-detective/doc-detective/issues/502)) ([faf5521](https://github.com/doc-detective/doc-detective/commit/faf552125640a64b46a30dad6621d5b44298a970)), closes [#501](https://github.com/doc-detective/doc-detective/issues/501)

# [4.20.0](https://github.com/doc-detective/doc-detective/compare/v4.19.0...v4.20.0) (2026-07-04)


### Features

* native Windows app surfaces via startSurface (native-app phase A1) ([#491](https://github.com/doc-detective/doc-detective/issues/491)) ([2ef5d5c](https://github.com/doc-detective/doc-detective/commit/2ef5d5c92d6af78e3cb9c781d3d4b8982a6675f3)), closes [#483](https://github.com/doc-detective/doc-detective/issues/483)

# [4.19.0](https://github.com/doc-detective/doc-detective/compare/v4.18.0...v4.19.0) (2026-07-03)


### Features

* multiple concurrent browser surfaces (multi-surface Phase 4) ([#483](https://github.com/doc-detective/doc-detective/issues/483)) ([8c521a2](https://github.com/doc-detective/doc-detective/commit/8c521a22c094144ca394692f635eb3b25c369e2d))

# [4.18.0](https://github.com/doc-detective/doc-detective/compare/v4.17.1...v4.18.0) (2026-07-02)


### Bug Fixes

* **click:** run click sub-effect for string shorthand ([#470](https://github.com/doc-detective/doc-detective/issues/470)) ([935a2b1](https://github.com/doc-detective/doc-detective/commit/935a2b101fc39818124d41d0ce05ed78fa28fff9))
* **core:** await Appium server tree-kill so browsers don't orphan ([#480](https://github.com/doc-detective/doc-detective/issues/480)) ([22d019c](https://github.com/doc-detective/doc-detective/commit/22d019c9793a12475f41006e51059e748dca5853))
* **core:** tolerate missing config.environment on pre-resolved API configs ([#478](https://github.com/doc-detective/doc-detective/issues/478)) ([09eee9c](https://github.com/doc-detective/doc-detective/commit/09eee9cb5ca33fe35c876b3b3c7a015edec64a6d))


### Features

* browser multi-tab and multi-window targeting (multi-surface Phase 3) ([#468](https://github.com/doc-detective/doc-detective/issues/468)) ([90233b5](https://github.com/doc-detective/doc-detective/commit/90233b5e2f2f0d9ca043f47839f4fe8795144d2b))

## [4.17.1](https://github.com/doc-detective/doc-detective/compare/v4.17.0...v4.17.1) (2026-07-01)


### Bug Fixes

* **core:** detect IPv4-mapped IPv6 private addresses in the SSRF guard ([#428](https://github.com/doc-detective/doc-detective/issues/428)) ([66c5860](https://github.com/doc-detective/doc-detective/commit/66c5860f9433e21bd55274e9a55e750429ce7a62)), closes [#427](https://github.com/doc-detective/doc-detective/issues/427)
* **core:** emit the spec for runShell-fileType files ([#435](https://github.com/doc-detective/doc-detective/issues/435)) ([1b0fa75](https://github.com/doc-detective/doc-detective/commit/1b0fa75177b8c759be438d0b478298d978d61339))
* **core:** split string headers on the first colon only ([#438](https://github.com/doc-detective/doc-detective/issues/438)) ([bf8a9ee](https://github.com/doc-detective/doc-detective/commit/bf8a9ee11074bc4077790ba195f30f861d4e7f03))
* **expressions:** preserve original {{...}} on embedded-expression failure ([#446](https://github.com/doc-detective/doc-detective/issues/446)) ([91909ec](https://github.com/doc-detective/doc-detective/commit/91909ec7da44f4b19c8eedbb9c7336da6e2fa8ea)), closes [#423](https://github.com/doc-detective/doc-detective/issues/423) [#424](https://github.com/doc-detective/doc-detective/issues/424)
* **httpRequest:** report nested unexpected fields by dot-path ([#443](https://github.com/doc-detective/doc-detective/issues/443)) ([0060d29](https://github.com/doc-detective/doc-detective/commit/0060d297e859a6e89eae4158f64fec9281773bfe))

# [4.17.0](https://github.com/doc-detective/doc-detective/compare/v4.16.0...v4.17.0) (2026-06-30)


### Features

* **reporter:** nest run artifacts as REST-style runs/specs/tests/contexts tree ([#415](https://github.com/doc-detective/doc-detective/issues/415)) ([cc709be](https://github.com/doc-detective/doc-detective/commit/cc709bec3f370a17d4974fad0d869c36f502e95e))

# [4.17.0-nested-run-artifacts.1](https://github.com/doc-detective/doc-detective/compare/v4.16.0...v4.17.0-nested-run-artifacts.1) (2026-06-29)


### Bug Fixes

* **reporter:** collision-resistant path segments, exercise spec-level autoScreenshot inheritance ([9023d87](https://github.com/doc-detective/doc-detective/commit/9023d87ee7c3daf792e34b685a55c6add6bb1995))
* **reporter:** require child-of-runs confinement, cap default 32, add boundary tests ([c30dbb7](https://github.com/doc-detective/doc-detective/commit/c30dbb7d50ba896081137a3a990c283f679920be))


### Features

* **reporter:** nest run artifacts as REST-style runs/specs/tests/contexts tree ([20ce31e](https://github.com/doc-detective/doc-detective/commit/20ce31eff641e7b6f2d0905ce7afb1d44dc63e16))

# [4.16.0](https://github.com/doc-detective/doc-detective/compare/v4.15.3...v4.16.0) (2026-06-29)


### Features

* **runner:** validate browser drivers and fall back across browsers ([#413](https://github.com/doc-detective/doc-detective/issues/413)) ([c52c5c3](https://github.com/doc-detective/doc-detective/commit/c52c5c38fd6437527d7d17d9ec697f553ebe2037))

## [4.15.3](https://github.com/doc-detective/doc-detective/compare/v4.15.2...v4.15.3) (2026-06-28)


### Bug Fixes

* **common:** sync generated schema descriptions with source ([ccd7515](https://github.com/doc-detective/doc-detective/commit/ccd75156547725cecddbbeb427cad2d8049127ac)), closes [#304](https://github.com/doc-detective/doc-detective/issues/304)
* **hints:** drop stale record-video concurrency warning ([2ebcf8b](https://github.com/doc-detective/doc-detective/commit/2ebcf8b0660b5f295f07a6d9f2054676bef7b2e1)), closes [#343](https://github.com/doc-detective/doc-detective/issues/343) [#380](https://github.com/doc-detective/doc-detective/issues/380) [#344](https://github.com/doc-detective/doc-detective/issues/344)

## [4.15.2](https://github.com/doc-detective/doc-detective/compare/v4.15.1...v4.15.2) (2026-06-28)


### Bug Fixes

* **record:** remove hand-edit to generated config schema page ([37d96c2](https://github.com/doc-detective/doc-detective/commit/37d96c2c9dade07343fcf308754fe6081d21598b))
* resolve base-branch merge conflicts ([dc8e0ec](https://github.com/doc-detective/doc-detective/commit/dc8e0ec5dc71c663ec8cbc10d7aa71e63b77c76c))

## [4.15.1](https://github.com/doc-detective/doc-detective/compare/v4.15.0...v4.15.1) (2026-06-27)


### Bug Fixes

* address PR [#394](https://github.com/doc-detective/doc-detective/issues/394) code-review findings (routing/expressions) ([#398](https://github.com/doc-detective/doc-detective/issues/398)) ([3bfea2b](https://github.com/doc-detective/doc-detective/commit/3bfea2bf0e8802008aa7d65fde3f92ed512720f0))
* **expressions:** inline only bare literals; quote all other string operands ([#400](https://github.com/doc-detective/doc-detective/issues/400)) ([e86123b](https://github.com/doc-detective/doc-detective/commit/e86123b9e15f2b07050a7c636c62b67b05a1290f))

# [4.15.0](https://github.com/doc-detective/doc-detective/compare/v4.14.1...v4.15.0) (2026-06-27)


### Bug Fixes

* **build:** decouple compile-time type from optional webdriverio dep ([#369](https://github.com/doc-detective/doc-detective/issues/369)) ([45d931d](https://github.com/doc-detective/doc-detective/commit/45d931d6a9dbf6cd99a2dc722ee22529c1f029f6))
* **expressions:** harden against ReDoS and incomplete string escaping ([dc4f705](https://github.com/doc-detective/doc-detective/commit/dc4f705786f6838b8283dc28c1f1c1f1ac22cc4b))
* **runner:** clear self-kill watchdog when main() completes ([#368](https://github.com/doc-detective/doc-detective/issues/368)) ([ad859a2](https://github.com/doc-detective/doc-detective/commit/ad859a258c4590f57123f24d4fb186aeb6f6ae51))
* **runtime:** resolve pure-ESM heavy deps so appium v3/v5 drivers load ([4d0e98e](https://github.com/doc-detective/doc-detective/commit/4d0e98e8ab36510b1a8d892daf9a8b06beb85e62))
* **schema:** bound retry.delay and type assertion expected/actual ([4a4ae70](https://github.com/doc-detective/doc-detective/commit/4a4ae706f3d54c345b7d841d42687e279d55666b))


### Features

* **assertions:** convert all step actions to the unified expression model ([2af1ee5](https://github.com/doc-detective/doc-detective/commit/2af1ee539ed5363c6bb52e47206df9c3b848ec09)), closes [#355](https://github.com/doc-detective/doc-detective/issues/355)
* **assertions:** evaluate author-written custom assertions at runtime ([9b85713](https://github.com/doc-detective/doc-detective/commit/9b857138a8b7cf94f8762c79e34a78c7b0bacc85))
* dynamic-routing & assertions foundation (schema, expression engine, unified assertions) ([f4230f6](https://github.com/doc-detective/doc-detective/commit/f4230f668e186b411fe331fd03c2e4dffa74c7eb))
* **hints:** surface custom assertions and retry for transient errors ([#376](https://github.com/doc-detective/doc-detective/issues/376)) ([832629c](https://github.com/doc-detective/doc-detective/commit/832629c6add12b440e60b6e20c2e4381ed02c879))
* **routing:** spec-, test-, and step-level guard `if` conditional execution ([#362](https://github.com/doc-detective/doc-detective/issues/362)) ([e209ecd](https://github.com/doc-detective/doc-detective/commit/e209ecdc35927ff250619435ac0878ac4185b36c))
* **routing:** step goToStep action (index-driven step loop) ([#370](https://github.com/doc-detective/doc-detective/issues/370)) ([9a8fdc6](https://github.com/doc-detective/doc-detective/commit/9a8fdc63c06784466c3071d7494c5fa47825df64))
* **routing:** step retry action (limit/delay/backoff) ([#366](https://github.com/doc-detective/doc-detective/issues/366)) ([778a395](https://github.com/doc-detective/doc-detective/commit/778a39588a6b2658d26dda8aca03275a33f4d567))
* **routing:** step-level onPass/onFail/onWarning/onSkip handlers (continue/stop) ([#364](https://github.com/doc-detective/doc-detective/issues/364)) ([102e293](https://github.com/doc-detective/doc-detective/commit/102e293a172dcb9f3c0e66d232be3d2d4067c243))
* **routing:** test-level goToTest action on the sequencer ([#374](https://github.com/doc-detective/doc-detective/issues/374)) ([1b37a27](https://github.com/doc-detective/doc-detective/commit/1b37a27243b2fbdf6e9427d0ee6699bdfe61f379))
* **routing:** test-level routing handlers (continue/stop) via non-breaking sequencer ([#372](https://github.com/doc-detective/doc-detective/issues/372)) ([32bb7a9](https://github.com/doc-detective/doc-detective/commit/32bb7a9d468b740037aa4555b9721baadcdc0c8e))
* **runner:** resource-aware scheduler for shared-display recordings ([#380](https://github.com/doc-detective/doc-detective/issues/380)) ([a5a5900](https://github.com/doc-detective/doc-detective/commit/a5a590062767c5e2a0c1893e4bfaa30ba9a0da40)), closes [#379](https://github.com/doc-detective/doc-detective/issues/379) [#379](https://github.com/doc-detective/doc-detective/issues/379)
* **runner:** run background processes under a PTY for full TUIs (`background.tty`) ([1d12cef](https://github.com/doc-detective/doc-detective/commit/1d12cef2782fac56e50d564d35eb56567beeeda7))
* **runner:** support long-running background processes for runShell/runCode ([#381](https://github.com/doc-detective/doc-detective/issues/381)) ([7f55a32](https://github.com/doc-detective/doc-detective/commit/7f55a32556f23e6004c7c89e6631b40e1aea0146))
* **runner:** type keystrokes to background processes via `surface` ([#386](https://github.com/doc-detective/doc-detective/issues/386)) ([cc885c2](https://github.com/doc-detective/doc-detective/commit/cc885c2cbd97df54254a5ac70a5aed5adccad2db)), closes [384/#385](https://github.com/doc-detective/doc-detective/issues/385)

# [4.15.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.14.1...v4.15.0-next.1) (2026-06-27)


### Bug Fixes

* **build:** decouple compile-time type from optional webdriverio dep ([#369](https://github.com/doc-detective/doc-detective/issues/369)) ([45d931d](https://github.com/doc-detective/doc-detective/commit/45d931d6a9dbf6cd99a2dc722ee22529c1f029f6))
* **expressions:** harden against ReDoS and incomplete string escaping ([dc4f705](https://github.com/doc-detective/doc-detective/commit/dc4f705786f6838b8283dc28c1f1c1f1ac22cc4b))
* **runner:** clear self-kill watchdog when main() completes ([#368](https://github.com/doc-detective/doc-detective/issues/368)) ([ad859a2](https://github.com/doc-detective/doc-detective/commit/ad859a258c4590f57123f24d4fb186aeb6f6ae51))
* **runtime:** resolve pure-ESM heavy deps so appium v3/v5 drivers load ([4d0e98e](https://github.com/doc-detective/doc-detective/commit/4d0e98e8ab36510b1a8d892daf9a8b06beb85e62))
* **schema:** bound retry.delay and type assertion expected/actual ([4a4ae70](https://github.com/doc-detective/doc-detective/commit/4a4ae706f3d54c345b7d841d42687e279d55666b))


### Features

* **assertions:** convert all step actions to the unified expression model ([2af1ee5](https://github.com/doc-detective/doc-detective/commit/2af1ee539ed5363c6bb52e47206df9c3b848ec09)), closes [#355](https://github.com/doc-detective/doc-detective/issues/355)
* **assertions:** evaluate author-written custom assertions at runtime ([9b85713](https://github.com/doc-detective/doc-detective/commit/9b857138a8b7cf94f8762c79e34a78c7b0bacc85))
* dynamic-routing & assertions foundation (schema, expression engine, unified assertions) ([f4230f6](https://github.com/doc-detective/doc-detective/commit/f4230f668e186b411fe331fd03c2e4dffa74c7eb))
* **hints:** surface custom assertions and retry for transient errors ([#376](https://github.com/doc-detective/doc-detective/issues/376)) ([832629c](https://github.com/doc-detective/doc-detective/commit/832629c6add12b440e60b6e20c2e4381ed02c879))
* **routing:** spec-, test-, and step-level guard `if` conditional execution ([#362](https://github.com/doc-detective/doc-detective/issues/362)) ([e209ecd](https://github.com/doc-detective/doc-detective/commit/e209ecdc35927ff250619435ac0878ac4185b36c))
* **routing:** step goToStep action (index-driven step loop) ([#370](https://github.com/doc-detective/doc-detective/issues/370)) ([9a8fdc6](https://github.com/doc-detective/doc-detective/commit/9a8fdc63c06784466c3071d7494c5fa47825df64))
* **routing:** step retry action (limit/delay/backoff) ([#366](https://github.com/doc-detective/doc-detective/issues/366)) ([778a395](https://github.com/doc-detective/doc-detective/commit/778a39588a6b2658d26dda8aca03275a33f4d567))
* **routing:** step-level onPass/onFail/onWarning/onSkip handlers (continue/stop) ([#364](https://github.com/doc-detective/doc-detective/issues/364)) ([102e293](https://github.com/doc-detective/doc-detective/commit/102e293a172dcb9f3c0e66d232be3d2d4067c243))
* **routing:** test-level goToTest action on the sequencer ([#374](https://github.com/doc-detective/doc-detective/issues/374)) ([1b37a27](https://github.com/doc-detective/doc-detective/commit/1b37a27243b2fbdf6e9427d0ee6699bdfe61f379))
* **routing:** test-level routing handlers (continue/stop) via non-breaking sequencer ([#372](https://github.com/doc-detective/doc-detective/issues/372)) ([32bb7a9](https://github.com/doc-detective/doc-detective/commit/32bb7a9d468b740037aa4555b9721baadcdc0c8e))
* **runner:** resource-aware scheduler for shared-display recordings ([#380](https://github.com/doc-detective/doc-detective/issues/380)) ([a5a5900](https://github.com/doc-detective/doc-detective/commit/a5a590062767c5e2a0c1893e4bfaa30ba9a0da40)), closes [#379](https://github.com/doc-detective/doc-detective/issues/379) [#379](https://github.com/doc-detective/doc-detective/issues/379)
* **runner:** run background processes under a PTY for full TUIs (`background.tty`) ([1d12cef](https://github.com/doc-detective/doc-detective/commit/1d12cef2782fac56e50d564d35eb56567beeeda7))
* **runner:** support long-running background processes for runShell/runCode ([#381](https://github.com/doc-detective/doc-detective/issues/381)) ([7f55a32](https://github.com/doc-detective/doc-detective/commit/7f55a32556f23e6004c7c89e6631b40e1aea0146))
* **runner:** type keystrokes to background processes via `surface` ([#386](https://github.com/doc-detective/doc-detective/issues/386)) ([cc885c2](https://github.com/doc-detective/doc-detective/commit/cc885c2cbd97df54254a5ac70a5aed5adccad2db)), closes [384/#385](https://github.com/doc-detective/doc-detective/issues/385)

## [4.14.1](https://github.com/doc-detective/doc-detective/compare/v4.14.0...v4.14.1) (2026-06-22)


### Bug Fixes

* **runner:** gate advanced ordering under concurrentRunners ([#377](https://github.com/doc-detective/doc-detective/issues/377)) ([158c83e](https://github.com/doc-detective/doc-detective/commit/158c83e6d64a833aef4bea1bba39475d18c62259))

# [4.14.0](https://github.com/doc-detective/doc-detective/compare/v4.13.0...v4.14.0) (2026-06-18)


### Features

* **runner:** add runBrowserScript action to execute JavaScript in the browser context ([#352](https://github.com/doc-detective/doc-detective/issues/352)) ([f010c67](https://github.com/doc-detective/doc-detective/commit/f010c67dbd35e790df1bb8dcd3ae0db054c5e11b))

# [4.13.0](https://github.com/doc-detective/doc-detective/compare/v4.12.1...v4.13.0) (2026-06-17)


### Features

* **record:** autoRecord + multiple overlapping recordings ([#349](https://github.com/doc-detective/doc-detective/issues/349)) ([189d197](https://github.com/doc-detective/doc-detective/commit/189d1979319825bc43e10ad43e18bd293c19ece7)), closes [#348](https://github.com/doc-detective/doc-detective/issues/348) [#348](https://github.com/doc-detective/doc-detective/issues/348)

## [4.12.1](https://github.com/doc-detective/doc-detective/compare/v4.12.0...v4.12.1) (2026-06-17)


### Bug Fixes

* **runner:** skip run-folder creation when no artifacts are written ([#348](https://github.com/doc-detective/doc-detective/issues/348)) ([341b9c5](https://github.com/doc-detective/doc-detective/commit/341b9c5cd01569698901394785351b03f5aaf291))

# [4.12.0](https://github.com/doc-detective/doc-detective/compare/v4.11.1...v4.12.0) (2026-06-17)


### Features

* **debug:** cache, install, network, appium, provenance & findings sections for the diagnostic dump ([#347](https://github.com/doc-detective/doc-detective/issues/347)) ([5a9344c](https://github.com/doc-detective/doc-detective/commit/5a9344c5d4f180d595ada13bcfda3a9b02449ea1)), closes [#2](https://github.com/doc-detective/doc-detective/issues/2) [#6](https://github.com/doc-detective/doc-detective/issues/6) [#1](https://github.com/doc-detective/doc-detective/issues/1) [#5](https://github.com/doc-detective/doc-detective/issues/5) [#4](https://github.com/doc-detective/doc-detective/issues/4) [#3](https://github.com/doc-detective/doc-detective/issues/3)

## [4.11.1](https://github.com/doc-detective/doc-detective/compare/v4.11.0...v4.11.1) (2026-06-16)


### Bug Fixes

* **reporters:** keep per-run JSON path as the last "results at" token ([#346](https://github.com/doc-detective/doc-detective/issues/346)) ([79f35b8](https://github.com/doc-detective/doc-detective/commit/79f35b85ca6a62fd5c986afb6b9918ec6f222eae)), closes [#341](https://github.com/doc-detective/doc-detective/issues/341)

# [4.11.0](https://github.com/doc-detective/doc-detective/compare/v4.10.0...v4.11.0) (2026-06-16)


### Features

* **record:** ffmpeg engine for any-app recording + concurrency-safe Chrome ([#343](https://github.com/doc-detective/doc-detective/issues/343)) ([36a83ba](https://github.com/doc-detective/doc-detective/commit/36a83ba172ac4c259455b167954df0990bf658d8))

# [4.10.0](https://github.com/doc-detective/doc-detective/compare/v4.9.0...v4.10.0) (2026-06-15)


### Features

* **reporters:** emit per-run HTML report in runFolder archive ([#341](https://github.com/doc-detective/doc-detective/issues/341)) ([baa83de](https://github.com/doc-detective/doc-detective/commit/baa83dee2b12b10ca38c241a857ac2a5314af423))

# [4.10.0-per-run-html-report.1](https://github.com/doc-detective/doc-detective/compare/v4.9.0...v4.10.0-per-run-html-report.1) (2026-06-15)


### Features

* **reporters:** emit per-run HTML report in runFolder archive ([f8ad42a](https://github.com/doc-detective/doc-detective/commit/f8ad42a69c32b918e3315addfe913a2815ec0943))

# [4.9.0](https://github.com/doc-detective/doc-detective/compare/v4.8.0...v4.9.0) (2026-06-14)


### Features

* auto screenshots, per-run artifact folders, and stable IDs ([#334](https://github.com/doc-detective/doc-detective/issues/334)) ([0527292](https://github.com/doc-detective/doc-detective/commit/0527292bb5270224548e4e03b22772531c8b33a6))

# [4.8.0](https://github.com/doc-detective/doc-detective/compare/v4.7.0...v4.8.0) (2026-06-14)


### Features

* concurrent test runners (parallel context execution) ([#332](https://github.com/doc-detective/doc-detective/issues/332)) ([dd24819](https://github.com/doc-detective/doc-detective/commit/dd24819798f7712067cae64378ba5c59bbbdfc20)), closes [doc-detective/core#337](https://github.com/doc-detective/core/issues/337) [#338](https://github.com/doc-detective/doc-detective/issues/338)
* **core:** runtime dependency detection + Appium warm-up guard ([#338](https://github.com/doc-detective/doc-detective/issues/338)) ([45adfaf](https://github.com/doc-detective/doc-detective/commit/45adfaf12db31b469916906581344760ce82e785))

# [4.7.0](https://github.com/doc-detective/doc-detective/compare/v4.6.1...v4.7.0) (2026-06-13)


### Features

* **debug:** add diagnostic dump via debug subcommand and DOC_DETECTIVE_DEBUG ([#336](https://github.com/doc-detective/doc-detective/issues/336)) ([e417131](https://github.com/doc-detective/doc-detective/commit/e4171311d6abb5322a75746b94a2b30f9b463e8a))

## [4.6.1](https://github.com/doc-detective/doc-detective/compare/v4.6.0...v4.6.1) (2026-06-11)


### Bug Fixes

* **core:** keep browser detection read-only (no auto-install) ([#330](https://github.com/doc-detective/doc-detective/issues/330)) ([ff32472](https://github.com/doc-detective/doc-detective/commit/ff3247229d9a153d8035972e2181a42e7dd1ddce))

# [4.6.0](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0) (2026-06-11)


### Bug Fixes

* **core:** check stdout+stderr for Appium driver detection ([bfc37c6](https://github.com/doc-detective/doc-detective/commit/bfc37c6687ad2190e8e44fab1f834eee9dfab102))
* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([9fbf2b2](https://github.com/doc-detective/doc-detective/commit/9fbf2b2156f7832efc8a64a9098c04cf4cf2b277))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([366202e](https://github.com/doc-detective/doc-detective/commit/366202e65277b223e07466cedfd70b081b3976ed)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* declare node >=22.12.0 engine requirement ([e968059](https://github.com/doc-detective/doc-detective/commit/e9680596df88a17865f7defaf313735e48730ef9))
* **install:** bound the postinstall runtime pre-warm with a timeout ([#329](https://github.com/doc-detective/doc-detective/issues/329)) ([fb99ca7](https://github.com/doc-detective/doc-detective/commit/fb99ca7a83f6b2213bab71da16f234ac304cbcc7))
* **install:** clear log hint when the install.log stream errors ([fcb1d9b](https://github.com/doc-detective/doc-detective/commit/fcb1d9bbedaceda13efac618aeb277bcb86ae7c7))
* **install:** include peer companions in the install report ([19e1912](https://github.com/doc-detective/doc-detective/commit/19e19121603c406f9b04ea6c64be3b178ba00c1b))
* **install:** report peer companions in dry-run output ([0257797](https://github.com/doc-detective/doc-detective/commit/0257797d2439c5c9c8e98b48a05084af2512208b))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([f995df9](https://github.com/doc-detective/doc-detective/commit/f995df9f12c52152cf1a63982999a49ba21d30cb))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([09b985c](https://github.com/doc-detective/doc-detective/commit/09b985ca26d0b17f0465575899c55f45afb58082))
* **runtime:** anchor parseSemverCore to the full version string ([23b5463](https://github.com/doc-detective/doc-detective/commit/23b546361f4465962b338dc1a3f33e6e24035130))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([396605c](https://github.com/doc-detective/doc-detective/commit/396605c318cb00a907cb63161f6b1d3bddd73476))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([339c8b9](https://github.com/doc-detective/doc-detective/commit/339c8b9867979425ab52852e1594aca746103bfa)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([a3a36ca](https://github.com/doc-detective/doc-detective/commit/a3a36ca49261d390b1eda2f48c7197f5663d3425))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([2df7b63](https://github.com/doc-detective/doc-detective/commit/2df7b63c12055ce034909e85df70856fd1c56bbc)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([2b620b2](https://github.com/doc-detective/doc-detective/commit/2b620b24d6cb90766b63550fc91d912848801e3b))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([6811c53](https://github.com/doc-detective/doc-detective/commit/6811c53419ff122872d848eb3d179f32c11d7fad))


### Reverts

* Revert "ci(docker): backfill sharp native libs in the linux image" ([33ded97](https://github.com/doc-detective/doc-detective/commit/33ded97ba9bd14ce43419e450e32d0c16b7d704b))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-06-11)


### Bug Fixes

* **core:** check stdout+stderr for Appium driver detection ([e2c62f0](https://github.com/doc-detective/doc-detective/commit/e2c62f0cc63e37fde9e79e7a86dff7493b9ce1c6))
* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([44bd627](https://github.com/doc-detective/doc-detective/commit/44bd627b46c092c2b3a872f658d8fab044c1fdf9))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([128c429](https://github.com/doc-detective/doc-detective/commit/128c429bb56c890953a53699f1e2e841e835517c)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([9e09458](https://github.com/doc-detective/doc-detective/commit/9e09458a63cc1d32b5f08e122330b7666029fa89))
* declare node >=22.12.0 engine requirement ([6a04cb6](https://github.com/doc-detective/doc-detective/commit/6a04cb68c19a5410ca079e6a72c7e915eb75b9f1))
* **install:** bound the postinstall runtime pre-warm with a timeout ([#329](https://github.com/doc-detective/doc-detective/issues/329)) ([5831d6e](https://github.com/doc-detective/doc-detective/commit/5831d6e54b1a14ed682f1d931f50e5511d0f51f7))
* **install:** clear log hint when the install.log stream errors ([29b50b6](https://github.com/doc-detective/doc-detective/commit/29b50b61d3f0f7b63053eae1f9034f974f7938a8))
* **install:** include peer companions in the install report ([2507e4b](https://github.com/doc-detective/doc-detective/commit/2507e4be936c16a3303fe9ef455599b7ba3ddb6f))
* **install:** report peer companions in dry-run output ([d0410d5](https://github.com/doc-detective/doc-detective/commit/d0410d5e5bb7f0d3e12b4a98b5c54bc94a619f70))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([067303f](https://github.com/doc-detective/doc-detective/commit/067303f5c0439b33a4a3e1634bec4c92df165124))
* re-cut next prerelease after npm publish token failure ([b99a417](https://github.com/doc-detective/doc-detective/commit/b99a4179ce47ffb3c88064055f4931d084a1a9b2))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([b8969d2](https://github.com/doc-detective/doc-detective/commit/b8969d24523b96e9567e4a60c6f31b28cd567663))
* **runtime:** anchor parseSemverCore to the full version string ([24330a5](https://github.com/doc-detective/doc-detective/commit/24330a5c5cf56edd76d73cfc7e16cf35425e9599))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([13938ad](https://github.com/doc-detective/doc-detective/commit/13938adb7b2d0c22d9e239c88d5650d35ea1003d))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([152f792](https://github.com/doc-detective/doc-detective/commit/152f792f4961e5ebf285bbe61cdefcb4c4d1a79a)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([80883a6](https://github.com/doc-detective/doc-detective/commit/80883a6cd5b2cf5f9c5f0141ecbf970cb1958ca7))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([fbb13fe](https://github.com/doc-detective/doc-detective/commit/fbb13fe59f139a7c7a25135c8c6b3022b5ee1b44)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([cf15df1](https://github.com/doc-detective/doc-detective/commit/cf15df1f0f193be67326e3679de04a6a5c4501d4))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([1f70780](https://github.com/doc-detective/doc-detective/commit/1f70780384b343bf7de948a1d604478926bc496c))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-06-11)


### Bug Fixes

* **core:** check stdout+stderr for Appium driver detection ([e2c62f0](https://github.com/doc-detective/doc-detective/commit/e2c62f0cc63e37fde9e79e7a86dff7493b9ce1c6))
* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([44bd627](https://github.com/doc-detective/doc-detective/commit/44bd627b46c092c2b3a872f658d8fab044c1fdf9))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([128c429](https://github.com/doc-detective/doc-detective/commit/128c429bb56c890953a53699f1e2e841e835517c)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([9e09458](https://github.com/doc-detective/doc-detective/commit/9e09458a63cc1d32b5f08e122330b7666029fa89))
* declare node >=22.12.0 engine requirement ([6a04cb6](https://github.com/doc-detective/doc-detective/commit/6a04cb68c19a5410ca079e6a72c7e915eb75b9f1))
* **install:** clear log hint when the install.log stream errors ([29b50b6](https://github.com/doc-detective/doc-detective/commit/29b50b61d3f0f7b63053eae1f9034f974f7938a8))
* **install:** include peer companions in the install report ([2507e4b](https://github.com/doc-detective/doc-detective/commit/2507e4be936c16a3303fe9ef455599b7ba3ddb6f))
* **install:** report peer companions in dry-run output ([d0410d5](https://github.com/doc-detective/doc-detective/commit/d0410d5e5bb7f0d3e12b4a98b5c54bc94a619f70))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([067303f](https://github.com/doc-detective/doc-detective/commit/067303f5c0439b33a4a3e1634bec4c92df165124))
* re-cut next prerelease after npm publish token failure ([b99a417](https://github.com/doc-detective/doc-detective/commit/b99a4179ce47ffb3c88064055f4931d084a1a9b2))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([b8969d2](https://github.com/doc-detective/doc-detective/commit/b8969d24523b96e9567e4a60c6f31b28cd567663))
* **runtime:** anchor parseSemverCore to the full version string ([24330a5](https://github.com/doc-detective/doc-detective/commit/24330a5c5cf56edd76d73cfc7e16cf35425e9599))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([13938ad](https://github.com/doc-detective/doc-detective/commit/13938adb7b2d0c22d9e239c88d5650d35ea1003d))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([152f792](https://github.com/doc-detective/doc-detective/commit/152f792f4961e5ebf285bbe61cdefcb4c4d1a79a)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([80883a6](https://github.com/doc-detective/doc-detective/commit/80883a6cd5b2cf5f9c5f0141ecbf970cb1958ca7))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([fbb13fe](https://github.com/doc-detective/doc-detective/commit/fbb13fe59f139a7c7a25135c8c6b3022b5ee1b44)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([cf15df1](https://github.com/doc-detective/doc-detective/commit/cf15df1f0f193be67326e3679de04a6a5c4501d4))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([1f70780](https://github.com/doc-detective/doc-detective/commit/1f70780384b343bf7de948a1d604478926bc496c))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-06-11)


### Bug Fixes

* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([44bd627](https://github.com/doc-detective/doc-detective/commit/44bd627b46c092c2b3a872f658d8fab044c1fdf9))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([128c429](https://github.com/doc-detective/doc-detective/commit/128c429bb56c890953a53699f1e2e841e835517c)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([9e09458](https://github.com/doc-detective/doc-detective/commit/9e09458a63cc1d32b5f08e122330b7666029fa89))
* declare node >=22.12.0 engine requirement ([6a04cb6](https://github.com/doc-detective/doc-detective/commit/6a04cb68c19a5410ca079e6a72c7e915eb75b9f1))
* **install:** clear log hint when the install.log stream errors ([29b50b6](https://github.com/doc-detective/doc-detective/commit/29b50b61d3f0f7b63053eae1f9034f974f7938a8))
* **install:** include peer companions in the install report ([2507e4b](https://github.com/doc-detective/doc-detective/commit/2507e4be936c16a3303fe9ef455599b7ba3ddb6f))
* **install:** report peer companions in dry-run output ([d0410d5](https://github.com/doc-detective/doc-detective/commit/d0410d5e5bb7f0d3e12b4a98b5c54bc94a619f70))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([067303f](https://github.com/doc-detective/doc-detective/commit/067303f5c0439b33a4a3e1634bec4c92df165124))
* re-cut next prerelease after npm publish token failure ([b99a417](https://github.com/doc-detective/doc-detective/commit/b99a4179ce47ffb3c88064055f4931d084a1a9b2))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([b8969d2](https://github.com/doc-detective/doc-detective/commit/b8969d24523b96e9567e4a60c6f31b28cd567663))
* **runtime:** anchor parseSemverCore to the full version string ([24330a5](https://github.com/doc-detective/doc-detective/commit/24330a5c5cf56edd76d73cfc7e16cf35425e9599))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([13938ad](https://github.com/doc-detective/doc-detective/commit/13938adb7b2d0c22d9e239c88d5650d35ea1003d))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([152f792](https://github.com/doc-detective/doc-detective/commit/152f792f4961e5ebf285bbe61cdefcb4c4d1a79a)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([80883a6](https://github.com/doc-detective/doc-detective/commit/80883a6cd5b2cf5f9c5f0141ecbf970cb1958ca7))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([fbb13fe](https://github.com/doc-detective/doc-detective/commit/fbb13fe59f139a7c7a25135c8c6b3022b5ee1b44)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([cf15df1](https://github.com/doc-detective/doc-detective/commit/cf15df1f0f193be67326e3679de04a6a5c4501d4))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([1f70780](https://github.com/doc-detective/doc-detective/commit/1f70780384b343bf7de948a1d604478926bc496c))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-06-11)


### Bug Fixes

* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([44bd627](https://github.com/doc-detective/doc-detective/commit/44bd627b46c092c2b3a872f658d8fab044c1fdf9))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([128c429](https://github.com/doc-detective/doc-detective/commit/128c429bb56c890953a53699f1e2e841e835517c)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([9e09458](https://github.com/doc-detective/doc-detective/commit/9e09458a63cc1d32b5f08e122330b7666029fa89))
* declare node >=22.12.0 engine requirement ([6a04cb6](https://github.com/doc-detective/doc-detective/commit/6a04cb68c19a5410ca079e6a72c7e915eb75b9f1))
* **install:** report peer companions in dry-run output ([d0410d5](https://github.com/doc-detective/doc-detective/commit/d0410d5e5bb7f0d3e12b4a98b5c54bc94a619f70))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([067303f](https://github.com/doc-detective/doc-detective/commit/067303f5c0439b33a4a3e1634bec4c92df165124))
* re-cut next prerelease after npm publish token failure ([b99a417](https://github.com/doc-detective/doc-detective/commit/b99a4179ce47ffb3c88064055f4931d084a1a9b2))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([b8969d2](https://github.com/doc-detective/doc-detective/commit/b8969d24523b96e9567e4a60c6f31b28cd567663))
* **runtime:** anchor parseSemverCore to the full version string ([24330a5](https://github.com/doc-detective/doc-detective/commit/24330a5c5cf56edd76d73cfc7e16cf35425e9599))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([13938ad](https://github.com/doc-detective/doc-detective/commit/13938adb7b2d0c22d9e239c88d5650d35ea1003d))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([152f792](https://github.com/doc-detective/doc-detective/commit/152f792f4961e5ebf285bbe61cdefcb4c4d1a79a)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([80883a6](https://github.com/doc-detective/doc-detective/commit/80883a6cd5b2cf5f9c5f0141ecbf970cb1958ca7))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([fbb13fe](https://github.com/doc-detective/doc-detective/commit/fbb13fe59f139a7c7a25135c8c6b3022b5ee1b44)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([cf15df1](https://github.com/doc-detective/doc-detective/commit/cf15df1f0f193be67326e3679de04a6a5c4501d4))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([1f70780](https://github.com/doc-detective/doc-detective/commit/1f70780384b343bf7de948a1d604478926bc496c))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-06-11)


### Bug Fixes

* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([44bd627](https://github.com/doc-detective/doc-detective/commit/44bd627b46c092c2b3a872f658d8fab044c1fdf9))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([128c429](https://github.com/doc-detective/doc-detective/commit/128c429bb56c890953a53699f1e2e841e835517c)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([9e09458](https://github.com/doc-detective/doc-detective/commit/9e09458a63cc1d32b5f08e122330b7666029fa89))
* declare node >=22.12.0 engine requirement ([6a04cb6](https://github.com/doc-detective/doc-detective/commit/6a04cb68c19a5410ca079e6a72c7e915eb75b9f1))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([067303f](https://github.com/doc-detective/doc-detective/commit/067303f5c0439b33a4a3e1634bec4c92df165124))
* re-cut next prerelease after npm publish token failure ([b99a417](https://github.com/doc-detective/doc-detective/commit/b99a4179ce47ffb3c88064055f4931d084a1a9b2))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([b8969d2](https://github.com/doc-detective/doc-detective/commit/b8969d24523b96e9567e4a60c6f31b28cd567663))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([13938ad](https://github.com/doc-detective/doc-detective/commit/13938adb7b2d0c22d9e239c88d5650d35ea1003d))
* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([152f792](https://github.com/doc-detective/doc-detective/commit/152f792f4961e5ebf285bbe61cdefcb4c4d1a79a)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([80883a6](https://github.com/doc-detective/doc-detective/commit/80883a6cd5b2cf5f9c5f0141ecbf970cb1958ca7))


### Features

* **hints:** add post-run contextual hint system with 25 hints ([#303](https://github.com/doc-detective/doc-detective/issues/303)) ([1e2bf43](https://github.com/doc-detective/doc-detective/commit/1e2bf43245c993744ae1967a064005ffe33b21d5))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([fbb13fe](https://github.com/doc-detective/doc-detective/commit/fbb13fe59f139a7c7a25135c8c6b3022b5ee1b44)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([cf15df1](https://github.com/doc-detective/doc-detective/commit/cf15df1f0f193be67326e3679de04a6a5c4501d4))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([1f70780](https://github.com/doc-detective/doc-detective/commit/1f70780384b343bf7de948a1d604478926bc496c))

# [4.6.0-next.11](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.10...v4.6.0-next.11) (2026-06-09)


### Bug Fixes

* **runtime:** map webkit alias to safari in inferRuntimeNeeds ([#323](https://github.com/doc-detective/doc-detective/issues/323)) ([1261698](https://github.com/doc-detective/doc-detective/commit/126169873fa4fa0b738374682468658e9cb0740b)), closes [#322](https://github.com/doc-detective/doc-detective/issues/322)

# [4.6.0-next.10](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.9...v4.6.0-next.10) (2026-06-09)


### Bug Fixes

* **core:** handle contexts with no resolvable browser ([#320](https://github.com/doc-detective/doc-detective/issues/320)) ([d750045](https://github.com/doc-detective/doc-detective/commit/d7500458effc6d3ffa1b45bc34884254119f3800))

# [4.6.0-next.9](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.8...v4.6.0-next.9) (2026-06-06)


### Bug Fixes

* **core:** self-provision Chrome runtime in getRunner on first use ([#319](https://github.com/doc-detective/doc-detective/issues/319)) ([7f08e61](https://github.com/doc-detective/doc-detective/commit/7f08e610ba6a61481b37bc2b27311d9b86cba08d))

# [4.6.0-next.8](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.7...v4.6.0-next.8) (2026-06-06)


### Features

* **install:** log full npm output to a file and surface it on failure ([#318](https://github.com/doc-detective/doc-detective/issues/318)) ([f8fec13](https://github.com/doc-detective/doc-detective/commit/f8fec13414b1f6581b3e00e77b569e2335314bf4))

# [4.6.0-install-failure-log.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-install-failure-log.1) (2026-06-05)


### Bug Fixes

* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([65b65fc](https://github.com/doc-detective/doc-detective/commit/65b65fc7bce576639ecf1a63ca363fb27211dbab)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* declare node >=22.12.0 engine requirement ([999378e](https://github.com/doc-detective/doc-detective/commit/999378e6d3af1ffe9105e6be259ffb9b6884debe))
* **install:** never crash or hang on a log-stream error ([a01b707](https://github.com/doc-detective/doc-detective/commit/a01b7070550a5bfac45d2c4efe245ff5dfc42100))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([17a8579](https://github.com/doc-detective/doc-detective/commit/17a85793981ecb8f3255d1db530670f7b98d1ee4))
* re-cut next prerelease after npm publish token failure ([197232b](https://github.com/doc-detective/doc-detective/commit/197232b6feb5795e1b134f1b5fbdb39c940c3a43))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([ef86d51](https://github.com/doc-detective/doc-detective/commit/ef86d510d5bea0e251eb68e7bb51c351c6febb90))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([21603dd](https://github.com/doc-detective/doc-detective/commit/21603dd653749c71855c004154984fab200ec74c))
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([82aa6d5](https://github.com/doc-detective/doc-detective/commit/82aa6d58a2e2bd93ec3cf08aed7d1e81b55b42ac))


### Features

* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([e7e1623](https://github.com/doc-detective/doc-detective/commit/e7e162364e3b1d6fbd637b5453ba1190f8772de2)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** log full npm output to a file and surface it on failure ([7c67d99](https://github.com/doc-detective/doc-detective/commit/7c67d99d099bc197ff23d6152dc4b4c746bd0fcf))
* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([13e2296](https://github.com/doc-detective/doc-detective/commit/13e22968320eafc16124e8913c10a3811f2f58a8))

# [4.6.0-next.7](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.6...v4.6.0-next.7) (2026-06-05)


### Bug Fixes

* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([65b65fc](https://github.com/doc-detective/doc-detective/commit/65b65fc7bce576639ecf1a63ca363fb27211dbab)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)


### Features

* **install:** pre-install runtime and browsers at postinstall by default ([#316](https://github.com/doc-detective/doc-detective/issues/316)) ([13e2296](https://github.com/doc-detective/doc-detective/commit/13e22968320eafc16124e8913c10a3811f2f58a8))

# [4.6.0-postinstall-runtime-default.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-postinstall-runtime-default.1) (2026-06-04)


### Bug Fixes

* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([#314](https://github.com/doc-detective/doc-detective/issues/314)) ([65b65fc](https://github.com/doc-detective/doc-detective/commit/65b65fc7bce576639ecf1a63ca363fb27211dbab)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* declare node >=22.12.0 engine requirement ([999378e](https://github.com/doc-detective/doc-detective/commit/999378e6d3af1ffe9105e6be259ffb9b6884debe))
* **install:** buffer npm stream remainders before filtering noise ([2ac5e0a](https://github.com/doc-detective/doc-detective/commit/2ac5e0a2daa3f3e1c218750970ba29d241a0e6b3))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([17a8579](https://github.com/doc-detective/doc-detective/commit/17a85793981ecb8f3255d1db530670f7b98d1ee4))
* **postinstall:** guard main() rejection and address review nits ([7a63379](https://github.com/doc-detective/doc-detective/commit/7a6337939591171c305eacadefbc55d1067fb71f))
* re-cut next prerelease after npm publish token failure ([197232b](https://github.com/doc-detective/doc-detective/commit/197232b6feb5795e1b134f1b5fbdb39c940c3a43))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([ef86d51](https://github.com/doc-detective/doc-detective/commit/ef86d510d5bea0e251eb68e7bb51c351c6febb90))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([21603dd](https://github.com/doc-detective/doc-detective/commit/21603dd653749c71855c004154984fab200ec74c))
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([82aa6d5](https://github.com/doc-detective/doc-detective/commit/82aa6d58a2e2bd93ec3cf08aed7d1e81b55b42ac))


### Features

* **install:** filter npm deprecation/funding noise from all install output ([06619e1](https://github.com/doc-detective/doc-detective/commit/06619e1afdb7e972cf7d830199f7c952c62333e6))
* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([e7e1623](https://github.com/doc-detective/doc-detective/commit/e7e162364e3b1d6fbd637b5453ba1190f8772de2)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)
* **install:** pre-install runtime and browsers at postinstall by default ([b2363f4](https://github.com/doc-detective/doc-detective/commit/b2363f41a804f01fd6f43da97c4b3837974203a3))

# [4.6.0-typekeys-lazy-webdriverio.2](https://github.com/doc-detective/doc-detective/compare/v4.6.0-typekeys-lazy-webdriverio.1...v4.6.0-typekeys-lazy-webdriverio.2) (2026-06-04)


### Bug Fixes

* **core:** only load webdriverio for typeKeys when a special token is present ([ae8faf8](https://github.com/doc-detective/doc-detective/commit/ae8faf84706efa06b1184261305b2d6912825f38))

# [4.6.0-typekeys-lazy-webdriverio.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-typekeys-lazy-webdriverio.1) (2026-06-04)


### Bug Fixes

* **core:** fail-soft on key-map load error and add subtract alias ([5901f0b](https://github.com/doc-detective/doc-detective/commit/5901f0b4691739b49df68c4939983151c7ddc1f1))
* **core:** lazy-load webdriverio Key in typeKeys so lean installs run ([bdc93b0](https://github.com/doc-detective/doc-detective/commit/bdc93b0cbe4d607ae6deb40ae29b982c84f1fd94)), closes [#312](https://github.com/doc-detective/doc-detective/issues/312)
* declare node >=22.12.0 engine requirement ([999378e](https://github.com/doc-detective/doc-detective/commit/999378e6d3af1ffe9105e6be259ffb9b6884debe))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([17a8579](https://github.com/doc-detective/doc-detective/commit/17a85793981ecb8f3255d1db530670f7b98d1ee4))
* re-cut next prerelease after npm publish token failure ([197232b](https://github.com/doc-detective/doc-detective/commit/197232b6feb5795e1b134f1b5fbdb39c940c3a43))
* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([ef86d51](https://github.com/doc-detective/doc-detective/commit/ef86d510d5bea0e251eb68e7bb51c351c6febb90))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([21603dd](https://github.com/doc-detective/doc-detective/commit/21603dd653749c71855c004154984fab200ec74c))
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([82aa6d5](https://github.com/doc-detective/doc-detective/commit/82aa6d58a2e2bd93ec3cf08aed7d1e81b55b42ac))


### Features

* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([e7e1623](https://github.com/doc-detective/doc-detective/commit/e7e162364e3b1d6fbd637b5453ba1190f8772de2)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)

# [4.6.0-next.6](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.5...v4.6.0-next.6) (2026-06-04)


### Bug Fixes

* **release:** apply publish manifest transform before npm reads it ([#312](https://github.com/doc-detective/doc-detective/issues/312)) ([ef86d51](https://github.com/doc-detective/doc-detective/commit/ef86d510d5bea0e251eb68e7bb51c351c6febb90))

# [4.6.0-publish-manifest-before-read.2](https://github.com/doc-detective/doc-detective/compare/v4.6.0-publish-manifest-before-read.1...v4.6.0-publish-manifest-before-read.2) (2026-06-03)


### Bug Fixes

* **release:** always drop optionalDependencies; harden guardrail with --json ([f555100](https://github.com/doc-detective/doc-detective/commit/f555100b47ff8a85cedefe21ddf4f8372688b6f8))
* **release:** restore manifest on process.exit() failure paths ([5ff6ae2](https://github.com/doc-detective/doc-detective/commit/5ff6ae2897cfa71e00a05c822cb124466335af29))

# [4.6.0-publish-manifest-before-read.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-publish-manifest-before-read.1) (2026-06-01)


### Bug Fixes

* declare node >=22.12.0 engine requirement ([999378e](https://github.com/doc-detective/doc-detective/commit/999378e6d3af1ffe9105e6be259ffb9b6884debe))
* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([17a8579](https://github.com/doc-detective/doc-detective/commit/17a85793981ecb8f3255d1db530670f7b98d1ee4))
* re-cut next prerelease after npm publish token failure ([197232b](https://github.com/doc-detective/doc-detective/commit/197232b6feb5795e1b134f1b5fbdb39c940c3a43))
* **release:** apply publish manifest transform before npm reads it ([b53262f](https://github.com/doc-detective/doc-detective/commit/b53262f45e3f184d36d3e9e6cacb0a4bd450cb3a))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([21603dd](https://github.com/doc-detective/doc-detective/commit/21603dd653749c71855c004154984fab200ec74c))
* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([82aa6d5](https://github.com/doc-detective/doc-detective/commit/82aa6d58a2e2bd93ec3cf08aed7d1e81b55b42ac))


### Features

* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([e7e1623](https://github.com/doc-detective/doc-detective/commit/e7e162364e3b1d6fbd637b5453ba1190f8772de2)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)

# [4.6.0-next.5](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.4...v4.6.0-next.5) (2026-06-01)


### Bug Fixes

* **runtime:** skip app detection in dry-run runs ([#311](https://github.com/doc-detective/doc-detective/issues/311)) ([82aa6d5](https://github.com/doc-detective/doc-detective/commit/82aa6d58a2e2bd93ec3cf08aed7d1e81b55b42ac))

# [4.6.0-next.4](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.3...v4.6.0-next.4) (2026-06-01)


### Bug Fixes

* declare node >=22.12.0 engine requirement ([999378e](https://github.com/doc-detective/doc-detective/commit/999378e6d3af1ffe9105e6be259ffb9b6884debe))

# [4.6.0-next.3](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.2...v4.6.0-next.3) (2026-06-01)


### Bug Fixes

* re-cut next prerelease after npm publish token failure ([197232b](https://github.com/doc-detective/doc-detective/commit/197232b6feb5795e1b134f1b5fbdb39c940c3a43))

# [4.6.0-next.2](https://github.com/doc-detective/doc-detective/compare/v4.6.0-next.1...v4.6.0-next.2) (2026-06-01)


### Bug Fixes

* **install:** stop heavy deps installing (and warning) on npm i ([#308](https://github.com/doc-detective/doc-detective/issues/308)) ([17a8579](https://github.com/doc-detective/doc-detective/commit/17a85793981ecb8f3255d1db530670f7b98d1ee4))
* **runtime:** bump @puppeteer/browsers to v3 for node 24 support ([#309](https://github.com/doc-detective/doc-detective/issues/309)) ([21603dd](https://github.com/doc-detective/doc-detective/commit/21603dd653749c71855c004154984fab200ec74c))

# [4.6.0-next.1](https://github.com/doc-detective/doc-detective/compare/v4.5.0...v4.6.0-next.1) (2026-05-12)


### Features

* **install:** lazy-install heavy deps and browsers via runtime cache ([#305](https://github.com/doc-detective/doc-detective/issues/305)) ([e7e1623](https://github.com/doc-detective/doc-detective/commit/e7e162364e3b1d6fbd637b5453ba1190f8772de2)), closes [#60](https://github.com/doc-detective/doc-detective/issues/60) [#60](https://github.com/doc-detective/doc-detective/issues/60)

# [4.5.0](https://github.com/doc-detective/doc-detective/compare/v4.4.0...v4.5.0) (2026-05-06)


### Features

* **appium:** use dynamic port to avoid conflicts ([#301](https://github.com/doc-detective/doc-detective/issues/301)) ([ce3ab86](https://github.com/doc-detective/doc-detective/commit/ce3ab862aef46d58dc1d5323b32f6f1b3e73e323))
* **platform:** add doc-detective.com runner entrypoint ([#302](https://github.com/doc-detective/doc-detective/issues/302)) ([44ded94](https://github.com/doc-detective/doc-detective/commit/44ded9423ebd6432a585a8cfca28c96110b50d3d))

# [4.4.0](https://github.com/doc-detective/doc-detective/compare/v4.3.0...v4.4.0) (2026-05-03)


### Features

* **cli:** add --dry-run flag to resolve tests without executing ([#292](https://github.com/doc-detective/doc-detective/issues/292)) ([a0bdb19](https://github.com/doc-detective/doc-detective/commit/a0bdb193b9b39cdf3f0012625504c67aa21dcbd9))

# [4.3.0](https://github.com/doc-detective/doc-detective/compare/v4.2.3...v4.3.0) (2026-04-30)


### Features

* **cli:** add --test and --spec filters for narrowing test runs ([#286](https://github.com/doc-detective/doc-detective/issues/286)) ([b19ac22](https://github.com/doc-detective/doc-detective/commit/b19ac2287487be6ebddf9a3fd24e3aecb5a1f470))

## [4.2.3](https://github.com/doc-detective/doc-detective/compare/v4.2.2...v4.2.3) (2026-04-28)


### Bug Fixes

* **ci:** close Appium port-bind race on Windows + Node 24 ([#282](https://github.com/doc-detective/doc-detective/issues/282)) ([cc1cc7b](https://github.com/doc-detective/doc-detective/commit/cc1cc7b59fb4e628cd929834eaac5cfa5656790e)), closes [#281](https://github.com/doc-detective/doc-detective/issues/281)
* **ci:** prevent late webdriver rejection from killing mocha on win32+node24 ([#281](https://github.com/doc-detective/doc-detective/issues/281)) ([d6b05d7](https://github.com/doc-detective/doc-detective/commit/d6b05d7421d88c144821282586dc692393e643e6))

## [4.2.2](https://github.com/doc-detective/doc-detective/compare/v4.2.1...v4.2.2) (2026-04-21)


### Bug Fixes

* **postinstall:** case-insensitive PATH filtering on Windows + safe undefined restore ([#276](https://github.com/doc-detective/doc-detective/issues/276)) ([050af3c](https://github.com/doc-detective/doc-detective/commit/050af3cc013e994b16c1546152463e6d48eeeb52))

## [4.2.1](https://github.com/doc-detective/doc-detective/compare/v4.2.0...v4.2.1) (2026-04-21)


### Bug Fixes

* **container-tests:** update fixtures for docs site move ([#277](https://github.com/doc-detective/doc-detective/issues/277)) ([afc0be3](https://github.com/doc-detective/doc-detective/commit/afc0be39da9016d2467bd282e8c06ca3f0a5e74d)), closes [#242](https://github.com/doc-detective/doc-detective/issues/242)

# [4.2.0](https://github.com/doc-detective/doc-detective/compare/v4.1.2...v4.2.0) (2026-04-20)


### Features

* **ci:** reusable promote.yml for manual release recovery ([#275](https://github.com/doc-detective/doc-detective/issues/275)) ([a690f3f](https://github.com/doc-detective/doc-detective/commit/a690f3fa1889e46c889c609b67b1f72faa67afd1)), closes [#272](https://github.com/doc-detective/doc-detective/issues/272)
* **postinstall:** offer to install agent tools for detected coding agents ([#273](https://github.com/doc-detective/doc-detective/issues/273)) ([88772fb](https://github.com/doc-detective/doc-detective/commit/88772fbc060dc42c3072705f1785c7a7d666c7f4))

## [4.1.2](https://github.com/doc-detective/doc-detective/compare/v4.1.1...v4.1.2) (2026-04-20)


### Bug Fixes

* **ci:** scope Docker push on rebuilds; reword stale comment ([#271](https://github.com/doc-detective/doc-detective/issues/271)) ([08461f3](https://github.com/doc-detective/doc-detective/commit/08461f3a930ec3e590d727bec6a45ef7a78a0ad4))

## [4.1.1](https://github.com/doc-detective/doc-detective/compare/v4.1.0...v4.1.1) (2026-04-20)


### Bug Fixes

* **ci:** host local test fixtures during release smoke test ([#269](https://github.com/doc-detective/doc-detective/issues/269)) ([adb0eb1](https://github.com/doc-detective/doc-detective/commit/adb0eb1ccab30d41f0ff572f9d3d82b88f1c8fbf))

# [4.1.0](https://github.com/doc-detective/doc-detective/compare/v4.0.2...v4.1.0) (2026-04-20)


### Bug Fixes

* **checkLink:** reduce false 429/403 failures from bot-protected sites ([#253](https://github.com/doc-detective/doc-detective/issues/253)) ([6a11a93](https://github.com/doc-detective/doc-detective/commit/6a11a93f55c06f5a6dd35239923409c9560521af))
* **ci:** correct repository URL in root package.json ([#267](https://github.com/doc-detective/doc-detective/issues/267)) ([99fddf0](https://github.com/doc-detective/doc-detective/commit/99fddf0cb44390860544a0100cba6fe3a1ea7691))
* **ci:** don't let husky reject semantic-release's own commit ([#268](https://github.com/doc-detective/doc-detective/issues/268)) ([91a76c6](https://github.com/doc-detective/doc-detective/commit/91a76c6238e12e7f29e6b2769bad5a4448b67737))
* **screenshot:** shift-rather-than-shrink crop clamp and tolerate aspect-ratio jitter ([#257](https://github.com/doc-detective/doc-detective/issues/257)) ([1431c9b](https://github.com/doc-detective/doc-detective/commit/1431c9bb1507952e3c051cde316529f085d39535))


### Features

* add `install-agents` CLI subcommand with six adapters ([#254](https://github.com/doc-detective/doc-detective/issues/254)) ([ae3f76d](https://github.com/doc-detective/doc-detective/commit/ae3f76d4cb4f56c09d2f74146985f1ac4936dcfd))
* add self-contained HTML test report reporter ([#255](https://github.com/doc-detective/doc-detective/issues/255)) ([253bd5a](https://github.com/doc-detective/doc-detective/commit/253bd5a8e5fb282a5621a69848b6bf59a6af288f))
* **ci:** stage → smoke → promote release pipeline ([#266](https://github.com/doc-detective/doc-detective/issues/266)) ([6fa2c82](https://github.com/doc-detective/doc-detective/commit/6fa2c82c8c6ee10ef9102852379c185c9ffd9742))
* **config:** support default query params via originParams (closes [#184](https://github.com/doc-detective/doc-detective/issues/184)) ([#261](https://github.com/doc-detective/doc-detective/issues/261)) ([dac029a](https://github.com/doc-detective/doc-detective/commit/dac029a8ff5f158b11c5a34c5b760360e531a9e1))
* migrate releases to semantic-release with conventional commits ([#259](https://github.com/doc-detective/doc-detective/issues/259)) ([370bc4c](https://github.com/doc-detective/doc-detective/commit/370bc4c471e632f1297ec3f2d18f2e0b0d96d58e))
* **screenshot:** accept URL paths as read-only reference images ([#262](https://github.com/doc-detective/doc-detective/issues/262)) ([d03c130](https://github.com/doc-detective/doc-detective/commit/d03c130f4223225c5a632bb15a1ab660b29551dd)), closes [#198](https://github.com/doc-detective/doc-detective/issues/198)
