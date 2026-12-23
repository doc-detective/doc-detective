[//]: # (test {"testId":"kitten-search-inline","detectSteps":false})

To search for American Shorthair kittens,

1. Go to [Kitten Search](http://localhost:8092/search.html).

   [//]: # (step {"goTo":{"url":"http://localhost:8092/search.html"}})
   [//]: # (step {"record":{"path":"search-results.gif"}})

2. In the search bar, enter "American Shorthair kittens", then press Enter.

   [//]: # (step {"find":{"selector":"#search-input","click":true}})
   [//]: # (step {"type":{"keys":["American Shorthair kittens","$ENTER$"]}})
   [//]: # (step {"find":{"selector":"[data-testid='search-results']"}})
   [//]: # (step {"stopRecord":true})

![](search-results.gif)
