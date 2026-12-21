Record typing in a field
========================

.. test {"testId":"capture-record-captions-object","detectSteps":false,"autoRecord":false,"runOn":[{"platforms":["windows","mac","linux"],"browsers":{"name":"chrome","headless":true}}]}

#. Go to `the type echo page <http://localhost:8092/type-echo.html>`_.

   .. step {"goTo":"http://localhost:8092/type-echo.html"}

#. Start recording with SubRip captions burned into the video.

   .. step {"record":{"path":"captions-object.mp4","directory":".dd-output","overwrite":"true","captions":{"format":"srt","embed":false,"burn":true}}}

#. Click **Type here:**.

   .. step {"click":"Type here:"}

#. Type "Hello".

   .. step {"type":"Hello"}

#. Wait a moment, then stop the recording.

   .. step {"wait":1000,"caption":"Wait for the page to echo the text."}

   .. step {"stopRecord":true}

.. test end
