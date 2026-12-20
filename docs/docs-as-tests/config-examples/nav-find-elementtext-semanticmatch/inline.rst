Find a reply by what it means
===========================

.. test {"testId":"nav-find-elementtext-semanticmatch","detectSteps":false}

#. Go to `the chat page <http://localhost:8092/chat-replies.html>`_.

   .. step {"goTo":"http://localhost:8092/chat-replies.html"}

#. Find the reply that says hello.

   .. step {"find":{"selector":".reply","elementText":{"semanticMatch":"Says hello."}}}

#. Click the reply that says hello.

   .. step {"click":{"selector":".reply","elementText":{"semanticMatch":"Says hello."}}}

.. test end
