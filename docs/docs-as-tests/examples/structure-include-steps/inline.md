# Check the cookie

<!-- test {"testId":"structure-include-steps","detectSteps":false} -->

1. Set the cookie at [its link](http://localhost:8092/cookies/set/structure-include/on).
   <!-- step {"goTo":"http://localhost:8092/cookies/set/structure-include/on"} -->
2. Open the cookies page.
   <!-- step {"includeSteps":"open-cookies.spec.json"} -->
3. Check that the page lists `structure-include=on`.
   <!-- step {"find":"structure-include=on"} -->

<!-- test end -->
