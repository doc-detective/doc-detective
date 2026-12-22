Choose one file
===============

.. test {"testId":"nav-upload-string","detectSteps":false}

#. Go to `the upload page <http://localhost:8092/upload.html>`_.

   .. step {"goTo":"http://localhost:8092/upload.html"}

#. For **Choose a file**, select the receipt file.

   .. step {"upload":{"selector":"#single","path":"receipt.txt"}}

#. Check that **Got receipt.txt** appears.

   .. step {"find":"Got receipt.txt"}

.. test end
