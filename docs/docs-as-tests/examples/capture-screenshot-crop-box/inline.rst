Save a screenshot of the top-left corner of a page
=================================================

.. test {"testId":"capture-screenshot-crop-box","detectSteps":false}

#. Go to `the sample form <http://localhost:8092/enhanced-elements.html>`_.

   .. step {"goTo":"http://localhost:8092/enhanced-elements.html"}

#. The **Submit by ID** button is near the top of the form. Capture the 200 by 200 pixel square in the top-left corner of the page.

   .. step {"screenshot":{"path":"crop-box.png","directory":".dd-output","overwrite":"true","crop":{"x":0,"y":0,"width":200,"height":200}}}

.. test end
