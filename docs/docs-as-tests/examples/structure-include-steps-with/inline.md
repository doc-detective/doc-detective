# Check the session cookie

<!-- test {"testId":"structure-include-steps-with","detectSteps":false} -->

1. Sign in.
   <!-- step {"includeSteps":{"path":"session.spec.json","testId":"set-session","with":{"name":"structure-include-with","value":"signed-in"}}} -->
2. Open the cookies page.
   <!-- step {"includeSteps":{"path":"session.spec.json","testId":"open-cookies"}} -->
3. Check that the page lists `structure-include-with=signed-in`.
   <!-- step {"find":"structure-include-with=signed-in"} -->

<!-- test end -->
