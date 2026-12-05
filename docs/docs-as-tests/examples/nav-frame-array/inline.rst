Confirm in a nested frame
=========================

.. test {"testId":"nav-frame-array","detectSteps":false}

#. Go to `the checkout page <http://localhost:8092/iframe-parent.html>`_.

   .. step {"goTo":"http://localhost:8092/iframe-parent.html"}

#. In the innermost frame, enter Thanks as the note.

   .. step {"type":{"keys":"Thanks","selector":"#note","frame":["#checkout","iframe[name=inner]"]}}

#. Attach your receipt as proof.

   .. step {"upload":{"selector":"#proof","path":"receipt.txt","frame":["#checkout","iframe[name=inner]"]}}

#. Click the confirm button in the innermost frame.

   .. step {"click":{"elementText":"Confirm in the inner frame","frame":["#checkout","iframe[name=inner]"]}}

#. Check that the innermost frame shows the confirmation.

   .. step {"find":{"elementText":"Confirmed in the inner frame","frame":["#checkout","iframe[name=inner]"]}}

.. test end
