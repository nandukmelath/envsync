# Examples

A realistic `.env` with fake secrets, and the `.env.example` envsync produced from it.

Run the tool against them from the repo root:

```bash
# See the generated example (already committed here):
node ../bin/envsync.js gen --env sample.env --example sample.env.example

# Check they're in sync:
node ../bin/envsync.js check --env sample.env --example sample.env.example
```

Notice that `sample.env.example` keeps the comments and section headers from
`sample.env`, but every value is blanked — no secret ever lands in the example.
