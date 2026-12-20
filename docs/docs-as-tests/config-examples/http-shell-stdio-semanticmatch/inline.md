<!-- test {"testId":"http-shell-stdio-semanticmatch","detectSteps":false} -->

# Check what command output means

Run this command. It says hello:

```shell
node -e "console.log('It says hello.')"
```

<!-- step {"runShell":{"command":"node -e \"console.log('It says hello.')\"","stdio":{"semanticMatch":"Says hello."}}} -->

<!-- test end -->
