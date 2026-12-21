# Narration from prose

A procedure whose captions come from its own sentences (ADR 01311). The steps are inline comments, so each one takes
the sentence written just before it.

<!-- test {"testId":"narration-prose","description":"Captions taken from the prose around inline steps, with nothing written for the video.","runOn":[{"platforms":["windows","mac"],"browsers":{"name":"chrome","headless":false}}]} -->
<!-- step {"goTo":"http://localhost:8092/type-echo.html"} -->
<!-- step {"record":{"path":"narration-prose.mp4","overwrite":"true","captions":true}} -->

Click the **Type here** label to focus the box. <!-- step {"click":"Type here:"} -->

Type a short message, and the page echoes it below.
<!-- step {"type":"Prose becomes captions."} -->

<!-- step {"stopRecord":true,"variables":{"N_CAP":"$$captionsPath"}} -->
<!-- step {"runShell":"node -e \"const c=require('fs').readFileSync(process.env.N_CAP,'utf8');process.exit(c.includes('Click the Type here label to focus the box.')&&c.includes('Type a short message, and the page echoes it below.')?0:1)\""} -->
<!-- test end -->
