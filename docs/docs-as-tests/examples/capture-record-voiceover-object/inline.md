<!-- test {"testId":"capture-record-voiceover-object","detectSteps":false,"autoRecord":false,"runOn":[{"platforms":["windows","mac","linux"],"browsers":{"name":"chrome","headless":true}}]} -->

# Record typing in a field

1. Go to [the type echo page](http://localhost:8092/type-echo.html).
   <!-- step {"goTo":"http://localhost:8092/type-echo.html"} -->
2. Start recording with the michael voice, a little faster.
   <!-- step {"record":{"path":"voice-object.mp4","directory":".dd-output","overwrite":"true","voiceover":{"voice":"michael","speed":1.1,"quality":"int8","pronunciations":{"Hello":"hello there"}}}} -->
3. Click **Type here:**.
   <!-- step {"click":"Type here:"} -->
4. Type "Hello".
   <!-- step {"type":"Hello"} -->
5. Wait a moment, then stop the recording.
   <!-- step {"wait":1000,"caption":"Wait for the page to echo the text."} -->
   <!-- step {"stopRecord":true} -->

<!-- test end -->
