# Security

Please use GitHub's private vulnerability reporting if enabled. Otherwise, open a
brief issue requesting a private reporting channel. Keep secrets, prompts, and
private project evidence out of public issues.

The extension accepts executable configuration from User Settings and requires
a trusted local workspace. A configured adapter runs with your user privileges.
Apply the permissions and egress rules your workflow requires.

The built-in model client accepts only HTTP loopback endpoints and rejects
redirects. A local proxy can still forward data to another service. Verify its
behavior and egress controls separately.

The extension does not submit cloud handoffs. Its credential-pattern check is a
review aid and cannot find every secret.
