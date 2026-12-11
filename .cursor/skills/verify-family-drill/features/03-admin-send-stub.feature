Feature: Admin send
  Scenario: Sending a practice email from the drill report
    Given I am signed in as the seeded demo organizer
    When I open "/admin" and press Send drill for Maya
    Then a notice says the practice email was sent or scheduled
