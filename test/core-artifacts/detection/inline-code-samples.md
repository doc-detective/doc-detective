# Statements in inline code

Doc Detective never reads a statement inside inline code, so a page can show one. Each sample below either fails the run when it's read, or isn't a valid step and stops the run with exit code 2.

<!-- test {"testId": "inline-code-samples", "description": "Reads the statements beside inline code, and none inside it."} -->

Write steps as `{/* step */}` comments, such as `{/* step {"runShell": "node -e \"process.exit(1)\""} */}`. {/* step {"runShell": "node -e \"process.exit(0)\""} */}

## The `{/* step */}` form

- Open with `{/*` and close with `*/}`. {/* step {"runShell": "node -v"} */}
- Show a backtick beside it: `` ` {/* step */} ``.

| Form | Example |
| --- | --- |
| Expression | `{/* step */}` |
| HTML | `<!-- step -->` |

A code span can wrap over a line: `a
[comment]: # (step (sample))
b`.

A statement can hold backticks. {/* step {"runShell": {"command": "node -v", "stdio": "/^v[^`]+$/"}} */}

<!-- test end -->
