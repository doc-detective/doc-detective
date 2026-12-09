# Check the session cookie

<!-- test {"testId":"structure-before-after-inline","description":"Check the session cookie while signed in, with inline setup and cleanup.","detectSteps":false,"before":[{"goTo":"http://localhost:8092/cookies/set/structure-inline-session/signed-in"}],"after":[{"goTo":"http://localhost:8092/cookies/set/structure-inline-session/signed-out"}]} -->

1. Start at [the cookies page](http://localhost:8092/cookies).
   <!-- step {"goTo":"http://localhost:8092/cookies"} -->
2. Check that the page lists `structure-inline-session=signed-in`.
   <!-- step {"find":"structure-inline-session=signed-in"} -->

<!-- test end -->
