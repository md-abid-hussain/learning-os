# Client snapshots for the rules tests

These files are a frozen copy of the client code the rules tests drive against the emulator (pack store, groups, policy, assignments, insights, exam tests, audio sharing, the sync transport). They came from the previous web app when it was removed. They are test fixtures: the rules tests exercise the same reads and writes a real client makes. Do not import them from the apps. When a rule changes, change the test and, if the client shape changes, this copy.
