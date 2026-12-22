Check what a response field means
=================================

.. test {"testId":"http-request-semanticmatch-object","detectSteps":false}

Send a ``POST`` request to ``http://localhost:8093/api/ask`` with an answer. Its ``answer`` says hello.

.. step {"httpRequest":{"url":"http://localhost:8093/api/ask","method":"post","request":{"body":{"answer":"It says hello."}},"response":{"semanticMatch":{"answer":"Says hello."}}}}

.. test end
