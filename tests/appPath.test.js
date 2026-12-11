import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isAppPath, routeFromPath } from '../src/lib/appPath.js'

describe('routeFromPath', () => {
  it('names the landing at the root', () => {
    assert.equal(routeFromPath('/'), 'landing')
    assert.equal(routeFromPath(''), 'landing')
    assert.equal(routeFromPath('/index.html'), 'landing')
  })

  it('names the two auth pages and the app', () => {
    assert.equal(routeFromPath('/login'), 'login')
    assert.equal(routeFromPath('/register'), 'register')
    assert.equal(routeFromPath('/app'), 'app')
    assert.equal(routeFromPath('/install'), 'install')
  })

  it('forgives one trailing slash, so a copied link does not 404', () => {
    assert.equal(routeFromPath('/login/'), 'login')
    assert.equal(routeFromPath('/register/'), 'register')
    assert.equal(routeFromPath('/app/'), 'app')
    assert.equal(routeFromPath('/install/'), 'install')
    assert.equal(routeFromPath('/index.html/'), 'landing')
  })

  it('sends anything else to the 404 page, including a doubled slash', () => {
    for (const path of ['/foo', '/foo/', '/settings', '/index.html/x', '//', '/mcp', '/login/x', '/app/today']) {
      assert.equal(routeFromPath(path), 'not-found', path)
    }
  })

  // Regression guard: the launch parameters (`/app?view=focus`,
  // `/app?new=task`) are read from `location.search`, never the pathname,
  // and App passes only the pathname here. A caller handing in a whole URL
  // would 404 every shortcut.
  it('judges the pathname alone, not a URL with a query', () => {
    assert.equal(routeFromPath('/?new=task'), 'not-found')
    assert.equal(routeFromPath('/app?view=focus'), 'not-found')
  })

  it('does not guess at a non-string', () => {
    assert.equal(routeFromPath(undefined), 'not-found')
    assert.equal(routeFromPath(null), 'not-found')
  })
})

describe('isAppPath', () => {
  it('is true only at the app address', () => {
    assert.equal(isAppPath('/app'), true)
    assert.equal(isAppPath('/app/'), true)
    assert.equal(isAppPath('/'), false)
    assert.equal(isAppPath('/login'), false)
    assert.equal(isAppPath('/register'), false)
  })
})
