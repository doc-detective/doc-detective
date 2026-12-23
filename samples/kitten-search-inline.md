[//]: # (test {"testId":"kitten-search-inline","detectSteps":false})

To search for American Shorthair kittens,

1. Go to [DuckDuckGo](https://www.duckduckgo.com).

   [//]: # (step {"goTo":{"url":"https://www.duckduckgo.com"}})
   [//]: # (step {"record":{"path":"search-results.gif"}})

2. In the search bar, enter "American Shorthair kittens", then press Enter.

   [//]: # (step {"find":{"selector":"#searchbox_input","click":true}})
   [//]: # (step {"type":{"keys":["American Shorthair kittens","$ENTER$"]}})
   [//]: # (step {"find":{"selector":"[data-testid='web-vertical']"}})
   [//]: # (step {"stopRecord":true})

![](search-results.gif)
