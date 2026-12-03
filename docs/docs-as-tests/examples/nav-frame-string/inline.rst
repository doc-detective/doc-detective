Pay in an embedded form
=======================

.. test {"testId":"nav-frame-string","detectSteps":false}

#. Go to `the checkout page <http://localhost:8092/iframe-parent.html>`_.

   .. step {"goTo":"http://localhost:8092/iframe-parent.html"}

#. In the payment form, enter 4242 as the card number.

   .. step {"type":{"keys":"4242","selector":"#card","frame":"#checkout"}}

#. Attach your receipt.

   .. step {"upload":{"selector":"#receipt","path":"receipt.txt","frame":"#checkout"}}

#. Click the form's pay button.

   .. step {"click":{"elementText":"Pay in the frame","frame":"#checkout"}}

#. Check that the form shows your payment.

   .. step {"find":{"elementText":"Paid in the frame","frame":"#checkout"}}

#. Check that **Top page not paid** still appears below the page's own button.

   .. step {"find":"Top page not paid"}

.. test end
