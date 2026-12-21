Choose several files
====================

.. test {"testId":"nav-upload-array","detectSteps":true}

#. Go to `the upload page <http://localhost:8092/upload.html>`_.

   .. step {"goTo":"http://localhost:8092/upload.html"}

#. For **Choose files**, select the receipt and the invoice.

   .. step {"upload":{"elementText":"Choose files","path":["receipt.txt","invoice.txt"]}}

#. Check that **Got receipt.txt and invoice.txt** appears.

.. test end
