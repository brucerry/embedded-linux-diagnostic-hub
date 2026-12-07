from unittest import TestCase
from first_open import safe_prompt_result
class PromptResult(TestCase):
    def test_counts_only_and_no_inference(self):
        observed={"status":"observed","newSystemWindows":2,"exactAppTitleMatches":1,"windowMs":35004,"namedKinds":["trust-warning"],"axBodyAttempts":1,"axBodyNamedKinds":["trust-warning"]}
        self.assertEqual(safe_prompt_result(observed),observed)
        self.assertEqual(safe_prompt_result({**observed,"newSystemWindows":0}),{"status":"unavailable"})
        for bad in ({**observed,"title":"raw"},{**observed,"exactAppTitleMatches":True},
                    {**observed,"newSystemWindows":257},{**observed,"windowMs":1200},
                    {**observed,"namedKinds":["arbitrary"]},{**observed,"axBodyAttempts":0},
                    {**observed,"axBodyNamedKinds":["foreign"]},None):
            self.assertEqual(safe_prompt_result(bad),{"status":"unavailable"})
