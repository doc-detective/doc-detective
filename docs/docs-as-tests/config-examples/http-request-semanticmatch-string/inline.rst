Check what a response means
===========================

.. test {"testId":"http-request-semanticmatch-string","detectSteps":false}

Send a ``POST`` request to ``http://localhost:8093/api/ask`` with an answer. The response says hello.

.. step {"httpRequest":{"url":"http://localhost:8093/api/ask","method":"post","request":{"body":{"answer":"It says hello."}},"response":{"semanticMatch":"Says hello."}}}

.. test end
