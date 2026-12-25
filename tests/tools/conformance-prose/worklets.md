The 12 import, credentials, CSP and referrer files of the four worklet types
pass whole. The 4 service-worker interception files fail 2 of 3 tests each
because the engine has no service-worker fetch interception yet. The
`idlharness` file fails because upstream WPT has no `/interfaces/worklets.idl`.
