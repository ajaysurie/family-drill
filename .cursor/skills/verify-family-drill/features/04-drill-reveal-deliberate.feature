Feature: Lesson page
  Scenario: Opening is noted, and confirming is recorded separately
    When I request "/d/drill-leo" without a browser
    Then nothing is recorded
    When I open "/d/drill-leo" in a browser
    Then drill.revealed is recorded and the page says the link was opened
    When I choose "Yes, I clicked the link in the email"
    Then lure.engaged is recorded and the confirmation is visible
