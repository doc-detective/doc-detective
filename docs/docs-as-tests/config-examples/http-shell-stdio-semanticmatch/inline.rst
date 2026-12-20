Check what command output means
===============================

.. test {"testId":"http-shell-stdio-semanticmatch","detectSteps":false}

Run this command. It says hello:

.. code-block:: shell

   node -e "console.log('It says hello.')"

.. step {"runShell":{"command":"node -e \"console.log('It says hello.')\"","stdio":{"semanticMatch":"Says hello."}}}

.. test end
