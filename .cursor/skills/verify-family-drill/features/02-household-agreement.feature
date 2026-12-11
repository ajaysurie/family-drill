Feature: Household
  Scenario: The seeded household is visible to its organizer
    Given I am signed in as the seeded demo organizer
    When I open "/household"
    Then I see Maya, Leo, and Ruth
