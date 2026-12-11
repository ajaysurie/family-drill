Feature: Public and agent pages
  Scenario: Docs, examples, and agent discovery files are healthy
    When I request "/docs/safety", "/examples", "/learn", "/llms.txt" and "/agent.md"
    Then each returns 200
    And "/api/mcp" without a code returns 401 with sign-in metadata
