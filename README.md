this is an app for a job listing at Keskkriminaalpolitsei küberkuritegude büroo

## task and data ambiguities and shortcomings
### XSS
one datapoint in the json had a note attribute that was:
`"<a href=\"javascript:alert(1)\">click</a> in profile bio"`

I assume this was an attempt to test my knowledge of input handling knowledge (preventing arbitrary JS from running)

