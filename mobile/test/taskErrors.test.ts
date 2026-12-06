import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isTaskGone } from '../src/location/taskErrors'

describe('stopping a location task that is already gone', () => {
  it('recognises the task manager saying the task is not registered', () => {
    const error = new Error(
      "Call to function 'ExpoLocation.stopLocationUpdatesAsync' has been rejected.\n→ Caused by: expo.modules.taskmanager.exceptions.TaskNotFoundException: Task 'evakuators-location' not found for app ID 'am.evakuators.driver'.",
    )
    assert.equal(isTaskGone(error), true)
  })

  it('lets any other failure through', () => {
    assert.equal(isTaskGone(new Error('Location services are disabled')), false)
    assert.equal(isTaskGone('TaskNotFoundException'), false)
  })
})
