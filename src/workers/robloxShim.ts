/**
 * Pure Lua 5.3 Roblox Luau compatibility & shader/UI preview runtime.
 * Loaded inside fengari-web so pasted Roblox scripts (Lighting, shaders,
 * ScreenGui, Color3, Vector3, UDim2, Enum, TweenService, RunService, etc.)
 * execute cleanly and report a live visual snapshot back to the canvas.
 */

export const ROBLOX_SHIM_LUA = `
do
  local __rb_used = false
  local __rb_instances = {}
  local __rb_services = {}
  local __rb_stepped = {}
  local __rb_sandbox_notes = {}
  local __rb_drawing = {}

  local function __mark()
    __rb_used = true
  end

  local function __note(msg)
    if #__rb_sandbox_notes < 6 then
      table.insert(__rb_sandbox_notes, tostring(msg))
    end
  end

  local function __clamp(v, mn, mx)
    v = tonumber(v) or 0
    if v < mn then return mn end
    if v > mx then return mx end
    return v
  end

  -- Safe helper math / table / string extensions common in Luau
  math.clamp = math.clamp or __clamp
  math.round = math.round or function(x)
    x = tonumber(x) or 0
    return x >= 0 and math.floor(x + 0.5) or math.ceil(x - 0.5)
  end
  math.sign = math.sign or function(x)
    x = tonumber(x) or 0
    return x > 0 and 1 or (x < 0 and -1 or 0)
  end
  math.noise = math.noise or function(x, y, z)
    x = tonumber(x) or 0
    y = tonumber(y) or 0
    z = tonumber(z) or 0
    return math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 0.5
  end

  table.find = table.find or function(t, val, init)
    if type(t) ~= "table" then return nil end
    for i = (init or 1), #t do
      if t[i] == val then return i end
    end
    return nil
  end
  table.clear = table.clear or function(t)
    if type(t) ~= "table" then return end
    for k in pairs(t) do t[k] = nil end
  end
  table.clone = table.clone or function(t)
    if type(t) ~= "table" then return t end
    local c = {}
    for k, v in pairs(t) do c[k] = v end
    return c
  end
  table.create = table.create or function(n, val)
    local t = {}
    if val ~= nil then
      for i = 1, (n or 0) do t[i] = val end
    end
    return t
  end

  string.split = string.split or function(str, sep)
    local out = {}
    sep = sep or ","
    if sep == "" then
      for i = 1, #str do out[i] = string.sub(str, i, i) end
      return out
    end
    local start = 1
    while true do
      local pos = string.find(str, sep, start, true)
      if not pos then
        table.insert(out, string.sub(str, start))
        break
      end
      table.insert(out, string.sub(str, start, pos - 1))
      start = pos + #sep
    end
    return out
  end

  -- Data Types
  local Color3_mt = {}
  Color3_mt.__index = Color3_mt
  function Color3_mt:Lerp(other, alpha)
    alpha = tonumber(alpha) or 0
    return Color3.new(
      self.R + ((other.R or 0) - self.R) * alpha,
      self.G + ((other.G or 0) - self.G) * alpha,
      self.B + ((other.B or 0) - self.B) * alpha
    )
  end
  function Color3_mt:ToHex()
    return string.format("%02x%02x%02x",
      math.floor(__clamp(self.R, 0, 1) * 255 + 0.5),
      math.floor(__clamp(self.G, 0, 1) * 255 + 0.5),
      math.floor(__clamp(self.B, 0, 1) * 255 + 0.5)
    )
  end
  function Color3_mt:ToHSV()
    local r, g, b = self.R, self.G, self.B
    local mx = math.max(r, g, b)
    local mn = math.min(r, g, b)
    local d = mx - mn
    local h = 0
    if d > 0 then
      if mx == r then h = ((g - b) / d) % 6
      elseif mx == g then h = (b - r) / d + 2
      else h = (r - g) / d + 4 end
      h = h / 6
    end
    local s = mx == 0 and 0 or d / mx
    return h, s, mx
  end
  function Color3_mt.__tostring(c)
    return string.format("Color3(%.2f, %.2f, %.2f)", c.R, c.G, c.B)
  end

  Color3 = {}
  function Color3.new(r, g, b)
    return setmetatable({
      R = __clamp(r or 0, 0, 1),
      G = __clamp(g or 0, 0, 1),
      B = __clamp(b or 0, 0, 1),
      _type = "Color3"
    }, Color3_mt)
  end
  function Color3.fromRGB(r, g, b)
    return Color3.new((tonumber(r) or 0) / 255, (tonumber(g) or 0) / 255, (tonumber(b) or 0) / 255)
  end
  function Color3.fromHSV(h, s, v)
    h = ((tonumber(h) or 0) % 1) * 6
    s = __clamp(s or 0, 0, 1)
    v = __clamp(v or 0, 0, 1)
    local i = math.floor(h)
    local f = h - i
    local p = v * (1 - s)
    local q = v * (1 - f * s)
    local t = v * (1 - (1 - f) * s)
    local m = i % 6
    if m == 0 then return Color3.new(v, t, p)
    elseif m == 1 then return Color3.new(q, v, p)
    elseif m == 2 then return Color3.new(p, v, t)
    elseif m == 3 then return Color3.new(p, q, v)
    elseif m == 4 then return Color3.new(t, p, v)
    else return Color3.new(v, p, q) end
  end
  function Color3.fromHex(hex)
    hex = tostring(hex or "ffffff"):gsub("#", "")
    local r = tonumber(hex:sub(1, 2), 16) or 255
    local g = tonumber(hex:sub(3, 4), 16) or 255
    local b = tonumber(hex:sub(5, 6), 16) or 255
    return Color3.fromRGB(r, g, b)
  end

  local Vector2_mt = {}
  Vector2_mt.__index = Vector2_mt
  function Vector2_mt.__add(a, b) return Vector2.new((a.X or 0) + (b.X or 0), (a.Y or 0) + (b.Y or 0)) end
  function Vector2_mt.__sub(a, b) return Vector2.new((a.X or 0) - (b.X or 0), (a.Y or 0) - (b.Y or 0)) end
  function Vector2_mt.__mul(a, b)
    if type(b) == "number" then return Vector2.new(a.X * b, a.Y * b) end
    if type(a) == "number" then return Vector2.new(b.X * a, b.Y * a) end
    return Vector2.new(a.X * b.X, a.Y * b.Y)
  end
  function Vector2_mt.__div(a, b)
    if type(b) == "number" then return Vector2.new(a.X / b, a.Y / b) end
    return Vector2.new(a.X / (b.X ~= 0 and b.X or 1), a.Y / (b.Y ~= 0 and b.Y or 1))
  end
  function Vector2_mt.__unm(a) return Vector2.new(-a.X, -a.Y) end
  function Vector2_mt:Lerp(o, t) return Vector2.new(self.X + (o.X - self.X) * t, self.Y + (o.Y - self.Y) * t) end
  function Vector2_mt.__tostring(v) return string.format("Vector2(%.2f, %.2f)", v.X, v.Y) end
  Vector2 = {}
  function Vector2.new(x, y)
    x = tonumber(x) or 0
    y = tonumber(y) or 0
    return setmetatable({ X = x, Y = y, Magnitude = math.sqrt(x * x + y * y), _type = "Vector2" }, Vector2_mt)
  end
  Vector2.zero = Vector2.new(0, 0)
  Vector2.one = Vector2.new(1, 1)

  local Vector3_mt = {}
  Vector3_mt.__index = Vector3_mt
  function Vector3_mt.__add(a, b) return Vector3.new((a.X or 0) + (b.X or 0), (a.Y or 0) + (b.Y or 0), (a.Z or 0) + (b.Z or 0)) end
  function Vector3_mt.__sub(a, b) return Vector3.new((a.X or 0) - (b.X or 0), (a.Y or 0) - (b.Y or 0), (a.Z or 0) - (b.Z or 0)) end
  function Vector3_mt.__mul(a, b)
    if type(b) == "number" then return Vector3.new(a.X * b, a.Y * b, a.Z * b) end
    if type(a) == "number" then return Vector3.new(b.X * a, b.Y * a, b.Z * a) end
    return Vector3.new(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
  end
  function Vector3_mt.__div(a, b)
    if type(b) == "number" then return Vector3.new(a.X / b, a.Y / b, a.Z / b) end
    return Vector3.new(a.X / (b.X ~= 0 and b.X or 1), a.Y / (b.Y ~= 0 and b.Y or 1), a.Z / (b.Z ~= 0 and b.Z or 1))
  end
  function Vector3_mt.__unm(a) return Vector3.new(-a.X, -a.Y, -a.Z) end
  function Vector3_mt:Dot(o) return self.X * o.X + self.Y * o.Y + self.Z * o.Z end
  function Vector3_mt:Cross(o)
    return Vector3.new(
      self.Y * o.Z - self.Z * o.Y,
      self.Z * o.X - self.X * o.Z,
      self.X * o.Y - self.Y * o.X
    )
  end
  function Vector3_mt:Lerp(o, t)
    return Vector3.new(self.X + (o.X - self.X) * t, self.Y + (o.Y - self.Y) * t, self.Z + (o.Z - self.Z) * t)
  end
  function Vector3_mt.__tostring(v) return string.format("Vector3(%.2f, %.2f, %.2f)", v.X, v.Y, v.Z) end
  Vector3 = {}
  function Vector3.new(x, y, z)
    x, y, z = tonumber(x) or 0, tonumber(y) or 0, tonumber(z) or 0
    local mag = math.sqrt(x * x + y * y + z * z)
    return setmetatable({ X = x, Y = y, Z = z, Magnitude = mag, _type = "Vector3" }, Vector3_mt)
  end
  Vector3.zero = Vector3.new(0, 0, 0)
  Vector3.one = Vector3.new(1, 1, 1)

  UDim = {
    new = function(s, o) return { Scale = tonumber(s) or 0, Offset = tonumber(o) or 0, _type = "UDim" } end
  }

  local UDim2_mt = {}
  UDim2_mt.__index = UDim2_mt
  function UDim2_mt.__add(a, b)
    return UDim2.new(a.X.Scale + b.X.Scale, a.X.Offset + b.X.Offset, a.Y.Scale + b.Y.Scale, a.Y.Offset + b.Y.Offset)
  end
  function UDim2_mt:Lerp(o, t)
    return UDim2.new(
      self.X.Scale + (o.X.Scale - self.X.Scale) * t,
      self.X.Offset + (o.X.Offset - self.X.Offset) * t,
      self.Y.Scale + (o.Y.Scale - self.Y.Scale) * t,
      self.Y.Offset + (o.Y.Offset - self.Y.Offset) * t
    )
  end
  UDim2 = {}
  function UDim2.new(xs, xo, ys, yo)
    return setmetatable({
      X = UDim.new(xs, xo),
      Y = UDim.new(ys, yo),
      _type = "UDim2"
    }, UDim2_mt)
  end
  function UDim2.fromScale(x, y) return UDim2.new(x, 0, y, 0) end
  function UDim2.fromOffset(x, y) return UDim2.new(0, x, 0, y) end

  local CFrame_mt = {}
  CFrame_mt.__index = CFrame_mt
  function CFrame_mt.__mul(a, b) return a end
  function CFrame_mt:Inverse() return self end
  function CFrame_mt:Lerp(o, t) return self end
  CFrame = {
    new = function(x, y, z)
      local pos = (type(x) == "table" and x.X ~= nil) and x or Vector3.new(x, y, z)
      return setmetatable({ Position = pos, LookVector = Vector3.new(0, 0, -1), UpVector = Vector3.new(0, 1, 0), RightVector = Vector3.new(1, 0, 0), _type = "CFrame" }, CFrame_mt)
    end,
    Angles = function() return CFrame.new(0, 0, 0) end,
    fromEulerAnglesXYZ = function() return CFrame.new(0, 0, 0) end,
    fromOrientation = function() return CFrame.new(0, 0, 0) end,
    lookAt = function(p) return CFrame.new(p) end,
    identity = nil
  }
  CFrame.identity = CFrame.new(0, 0, 0)

  NumberRange = { new = function(a, b) return { Min = a or 0, Max = b or a or 0 } end }
  NumberSequenceKeypoint = { new = function(t, v, e) return { Time = t, Value = v, Envelope = e or 0 } end }
  NumberSequence = { new = function(v) return { Keypoints = type(v) == "table" and v or { NumberSequenceKeypoint.new(0, v or 0), NumberSequenceKeypoint.new(1, v or 0) } } end }
  ColorSequenceKeypoint = { new = function(t, c) return { Time = t, Value = c } end }
  ColorSequence = { new = function(a, b)
    if type(a) == "table" and a.R ~= nil then
      return { Keypoints = { ColorSequenceKeypoint.new(0, a), ColorSequenceKeypoint.new(1, b or a) } }
    end
    return { Keypoints = type(a) == "table" and a or {} }
  end }
  TweenInfo = { new = function(t, style, dir) return { Time = tonumber(t) or 0.3, EasingStyle = style, EasingDirection = dir } end }
  Rect = { new = function(a, b, c, d) return { Min = Vector2.new(a, b), Max = Vector2.new(c, d) } end }
  Ray = { new = function(o, d) return { Origin = o, Direction = d } end }
  BrickColor = { new = function(v) return { Name = tostring(v or "White"), Color = Color3.new(1, 1, 1) } end }
  Font = {
    new = function(family, weight, style) return { Family = family, Weight = weight, Style = style } end,
    fromEnum = function(e) return { Family = tostring(e), _type = "Font" } end
  }

  -- Dynamic Enum supporting any Enum.X.Y
  Enum = setmetatable({}, {
    __index = function(_, enumName)
      local group = setmetatable({ _name = enumName }, {
        __index = function(_, itemName)
          return setmetatable({ Name = itemName, Value = 0, EnumType = enumName, _type = "EnumItem" }, {
            __tostring = function() return "Enum." .. tostring(enumName) .. "." .. tostring(itemName) end
          })
        end
      })
      return group
    end
  })

  -- Signals (Connect / Wait / Fire)
  local function __makeSignal(name)
    local handlers = {}
    local sig = {}
    function sig:Connect(fn)
      if type(fn) == "function" then
        table.insert(handlers, fn)
        if name == "RenderStepped" or name == "Heartbeat" or name == "Stepped" then
          table.insert(__rb_stepped, fn)
        end
      end
      return {
        Connected = true,
        Disconnect = function(self)
          self.Connected = false
          for i = #handlers, 1, -1 do
            if handlers[i] == fn then table.remove(handlers, i) end
          end
        end
      }
    end
    function sig:Once(fn) return self:Connect(fn) end
    function sig:Wait() return 0.016 end
    function sig:Fire(...)
      for _, fn in ipairs(handlers) do
        pcall(fn, ...)
      end
    end
    return sig
  end

  -- Instance & Proxy factory
  local __getService
  local function __makeInstance(className, customName)
    local props = {
      ClassName = className or "Instance",
      Name = customName or className or "Instance",
      Parent = nil,
      Enabled = true,
      Visible = true,
      Children = {},
      _events = {},
      _id = #__rb_instances + 1,
    }

    -- Defaults for Lighting & Shader effects
    if className == "Lighting" then
      props.Brightness = 2
      props.ClockTime = 14
      props.TimeOfDay = "14:00:00"
      props.Ambient = Color3.fromRGB(70, 70, 80)
      props.OutdoorAmbient = Color3.fromRGB(128, 128, 140)
      props.ColorShift_Top = Color3.fromRGB(255, 244, 224)
      props.ColorShift_Bottom = Color3.fromRGB(60, 70, 90)
      props.FogColor = Color3.fromRGB(192, 192, 200)
      props.FogStart = 0
      props.FogEnd = 1000
      props.ExposureCompensation = 0
      props.GlobalShadows = true
      props.ShadowSoftness = 0.2
    elseif className == "ColorCorrectionEffect" then
      props.Brightness = 0
      props.Contrast = 0
      props.Saturation = 0
      props.TintColor = Color3.new(1, 1, 1)
    elseif className == "BloomEffect" then
      props.Intensity = 0.4
      props.Size = 24
      props.Threshold = 0.9
    elseif className == "BlurEffect" then
      props.Size = 8
    elseif className == "SunRaysEffect" then
      props.Intensity = 0.25
      props.Spread = 1
    elseif className == "Atmosphere" then
      props.Density = 0.3
      props.Offset = 0.25
      props.Color = Color3.fromRGB(199, 199, 205)
      props.Decay = Color3.fromRGB(106, 112, 125)
      props.Glare = 0
      props.Haze = 0
    elseif className == "DepthOfFieldEffect" then
      props.FarIntensity = 0.1
      props.FocusDistance = 0.05
      props.InFocusRadius = 30
    elseif className == "Frame" or className == "TextButton" or className == "TextLabel" or className == "TextBox" or className == "ScrollingFrame" then
      props.Size = UDim2.new(0, 160, 0, 36)
      props.Position = UDim2.new(0, 20, 0, 20)
      props.AnchorPoint = Vector2.new(0, 0)
      props.BackgroundColor3 = Color3.fromRGB(14, 24, 18)
      props.BackgroundTransparency = 0
      props.TextColor3 = Color3.fromRGB(235, 250, 240)
      props.Text = ""
      props.TextSize = 14
      props.BorderSizePixel = 1
      props.BorderColor3 = Color3.fromRGB(0, 255, 85)
      props.CornerRadius = UDim.new(0, 0)
      props.ZIndex = 1
    end

    local inst = {}
    local mt = {}
    mt.__index = function(self, k)
      if rawget(props, k) ~= nil then return rawget(props, k) end
      if k == "GetChildren" then
        return function() return props.Children end
      elseif k == "GetDescendants" then
        return function()
          local out = {}
          local function walk(node)
            if node and node.Children then
              for _, c in ipairs(node.Children) do
                table.insert(out, c)
                walk(c)
              end
            end
          end
          walk(self)
          return out
        end
      elseif k == "FindFirstChild" or k == "FindFirstChildOfClass" or k == "FindFirstChildWhichIsA" or k == "WaitForChild" then
        return function(_, target, recursive)
          local wantClass = (k == "FindFirstChildOfClass" or k == "FindFirstChildWhichIsA")
          local function search(node, deep)
            if not node or not node.Children then return nil end
            for _, c in ipairs(node.Children) do
              if wantClass then
                if c.ClassName == target then return c end
              else
                if c.Name == target or c.ClassName == target then return c end
              end
            end
            if deep then
              for _, c in ipairs(node.Children) do
                local found = search(c, true)
                if found then return found end
              end
            end
            return nil
          end
          local hit = search(self, recursive == true)
          if hit then return hit end

          local propVal = rawget(props, target)
          if type(propVal) == "table" and propVal.ClassName then
            return propVal
          end

          if self == game and type(target) == "string" then
            if target == "Lighting" or target == "Workspace" or target == "Players" or target == "CoreGui" or target == "StarterGui" or target == "ReplicatedStorage" or target == "TweenService" or target == "RunService" or target == "UserInputService" or target == "SoundService" or target == "HttpService" or target == "Debris" then
              return __getService(target)
            end
          end

          if k == "WaitForChild" and type(target) == "string" then
            local fallback = __makeInstance("Folder", target)
            fallback.Parent = self
            return fallback
          end
          return nil
        end
      elseif k == "IsA" then
        return function(_, cls) return props.ClassName == cls or cls == "Instance" end
      elseif k == "IsDescendantOf" then
        return function(_, ancestor)
          local cur = props.Parent
          local guard = 0
          while cur and guard < 64 do
            if cur == ancestor then return true end
            cur = cur.Parent
            guard = guard + 1
          end
          return false
        end
      elseif k == "IsAncestorOf" then
        return function(_, other)
          if type(other) == "table" and other.IsDescendantOf then
            return other:IsDescendantOf(self)
          end
          return false
        end
      elseif k == "GetFullName" then
        return function()
          local parts = { props.Name }
          local cur = props.Parent
          local guard = 0
          while cur and cur ~= game and guard < 64 do
            table.insert(parts, 1, cur.Name or cur.ClassName)
            cur = cur.Parent
            guard = guard + 1
          end
          return table.concat(parts, ".")
        end
      elseif k == "Destroy" or k == "Remove" then
        return function()
          props.Enabled = false
          props.Visible = false
          props._destroyed = true
          if props.Parent and props.Parent.Children then
            for i = #props.Parent.Children, 1, -1 do
              if props.Parent.Children[i] == inst then
                table.remove(props.Parent.Children, i)
              end
            end
          end
          props.Parent = nil
        end
      elseif k == "Clone" then
        return function()
          local cp = __makeInstance(props.ClassName, props.Name)
          for pk, pv in pairs(props) do
            if pk ~= "Children" and pk ~= "_events" and pk ~= "_id" and pk ~= "Parent" then
              cp[pk] = pv
            end
          end
          return cp
        end
      elseif k == "SetAttribute" then
        return function(_, ak, av) props["_attr_" .. tostring(ak)] = av end
      elseif k == "GetAttribute" then
        return function(_, ak) return props["_attr_" .. tostring(ak)] end
      elseif k == "GetAttributes" then
        return function()
          local out = {}
          for pk, pv in pairs(props) do
            if type(pk) == "string" and pk:sub(1, 6) == "_attr_" then
              out[pk:sub(7)] = pv
            end
          end
          return out
        end
      elseif k == "ClearAllChildren" then
        return function() props.Children = {} end
      elseif k == "GetPlayers" and props.ClassName == "Players" then
        return function() return props.LocalPlayer and { props.LocalPlayer } or {} end
      elseif k == "IsClient" and props.ClassName == "RunService" then
        return function() return true end
      elseif k == "IsServer" and props.ClassName == "RunService" then
        return function() return false end
      elseif k == "IsStudio" and props.ClassName == "RunService" then
        return function() return false end
      elseif k == "Create" and props.ClassName == "TweenService" then
        return function(_, obj, _info, goal)
          return {
            Play = function()
              if type(goal) == "table" and obj ~= nil then
                for gk, gv in pairs(goal) do
                  pcall(function() obj[gk] = gv end)
                end
              end
            end,
            Cancel = function() end,
            Pause = function() end,
            Completed = __makeSignal("Completed"),
          }
        end
      elseif k == "GetMouse" then
        return function()
          return setmetatable({
            X = 0, Y = 0,
            Button1Down = __makeSignal("Button1Down"),
            Button1Up = __makeSignal("Button1Up"),
            KeyDown = __makeSignal("KeyDown"),
          }, { __index = function() return function() end end })
        end
      elseif k == "IsKeyDown" then
        return function() return false end
      elseif k == "GetMouseLocation" then
        return function() return Vector2.new(0, 0) end
      elseif k == "SetCore" or k == "SetCoreGuiEnabled" or k == "BindToRenderStep" or k == "UnbindFromRenderStep" then
        return function() end
      elseif k == "MouseButton1Click" or k == "MouseButton1Down" or k == "MouseButton1Up" or k == "Activated" or k == "MouseEnter" or k == "MouseLeave" or k == "InputBegan" or k == "InputEnded" or k == "InputChanged" or k == "Changed" or k == "RenderStepped" or k == "Heartbeat" or k == "Stepped" or k == "ChildAdded" or k == "ChildRemoved" or k == "DescendantAdded" or k == "DescendantRemoving" or k == "AncestryChanged" or k == "Destroying" or k == "PlayerAdded" or k == "PlayerRemoving" or k == "CharacterAdded" then
        if not props._events[k] then props._events[k] = __makeSignal(k) end
        return props._events[k]
      elseif k == "GetPropertyChangedSignal" then
        return function() return __makeSignal("PropertyChanged") end
      elseif k == "FindFirstAncestor" or k == "FindFirstAncestorOfClass" or k == "FindFirstAncestorWhichIsA" then
        return function(_, target)
          local cur = props.Parent
          local guard = 0
          while cur and guard < 64 do
            if cur.Name == target or cur.ClassName == target then return cur end
            cur = cur.Parent
            guard = guard + 1
          end
          return nil
        end
      end

      -- Check children by name
      for _, c in ipairs(props.Children) do
        if c.Name == k then return c end
      end
      return nil
    end

    mt.__newindex = function(_, k, v)
      if k == "Parent" then
        local oldParent = props.Parent
        if oldParent and oldParent ~= v and type(oldParent) == "table" and oldParent.Children then
          for i = #oldParent.Children, 1, -1 do
            if oldParent.Children[i] == inst then
              table.remove(oldParent.Children, i)
            end
          end
        end
        props.Parent = v
        if type(v) == "table" and v.Children then
          local exists = false
          for _, c in ipairs(v.Children) do
            if c == inst then exists = true break end
          end
          if not exists then table.insert(v.Children, inst) end
        end
        return
      end
      props[k] = v
      if k == "CornerRadius" and props.Parent then
        pcall(function() props.Parent.CornerRadius = v end)
      end
    end

    mt.__tostring = function() return props.Name end
    setmetatable(inst, mt)
    table.insert(__rb_instances, inst)
    return inst
  end

  Instance = {
    new = function(className, parent)
      __mark()
      local inst = __makeInstance(className, className)
      if parent ~= nil then
        inst.Parent = parent
      end
      return inst
    end
  }

  -- Core Services
  __getService = function(name)
    __mark()
    if not __rb_services[name] then
      local s = __makeInstance(name, name)
      if game ~= nil then
        s.Parent = game
      end
      if name == "Workspace" then
        local cam = __makeInstance("Camera", "CurrentCamera")
        cam.FieldOfView = 70
        cam.CFrame = CFrame.new(0, 5, 10)
        cam.Parent = s
        s.CurrentCamera = cam
        local terrain = __makeInstance("Terrain", "Terrain")
        terrain.Parent = s
        s.Terrain = terrain
        s.Gravity = 196.2
      elseif name == "Players" then
        local lp = __makeInstance("Player", "LocalPlayer")
        lp.Name = "Developer"
        lp.DisplayName = "Developer"
        lp.UserId = 1
        lp.Parent = s

        local pgui = __makeInstance("PlayerGui", "PlayerGui")
        pgui.Parent = lp
        lp.PlayerGui = pgui

        local backpack = __makeInstance("Backpack", "Backpack")
        backpack.Parent = lp
        lp.Backpack = backpack

        local pscripts = __makeInstance("PlayerScripts", "PlayerScripts")
        pscripts.Parent = lp
        lp.PlayerScripts = pscripts

        local char = __makeInstance("Model", "Character")
        char.Parent = lp
        local hum = __makeInstance("Humanoid", "Humanoid")
        hum.Parent = char
        local hrp = __makeInstance("Part", "HumanoidRootPart")
        hrp.Parent = char
        local head = __makeInstance("Part", "Head")
        head.Parent = char
        char.PrimaryPart = hrp
        lp.Character = char

        s.LocalPlayer = lp
      elseif name == "CoreGui" then
        local rg = __makeInstance("ScreenGui", "RobloxGui")
        rg.Parent = s
      elseif name == "UserInputService" then
        s.TouchEnabled = false
        s.KeyboardEnabled = true
        s.MouseEnabled = true
      end
      __rb_services[name] = s
    end
    return __rb_services[name]
  end

  game = __makeInstance("DataModel", "game")
  local __game_mt = getmetatable(game)
  local __orig_game_index = __game_mt.__index
  local __directServices = {
    Workspace = true, Lighting = true, Players = true, CoreGui = true,
    StarterGui = true, ReplicatedStorage = true, ReplicatedFirst = true,
    ServerStorage = true, ServerScriptService = true, TweenService = true,
    RunService = true, UserInputService = true, SoundService = true,
    HttpService = true, TextService = true, Debris = true, MarketplaceService = true,
    ContextActionService = true, StarterPack = true, StarterPlayer = true,
  }
  __game_mt.__index = function(self, k)
    if __directServices[k] then
      return __getService(k)
    end
    return __orig_game_index(self, k)
  end
  game.GetService = function(_, name) return __getService(name) end
  game.FindService = function(_, name) return __getService(name) end
  game.IsLoaded = function() return true end
  game.HttpGet = function()
    __mark()
    __note("HttpGet omitido en navegador (seguridad sandbox).")
    return ""
  end
  game.HttpGetAsync = game.HttpGet
  game.PlaceId = 0
  game.GameId = 0
  game.Loaded = __makeSignal("Loaded")
  workspace = __getService("Workspace")
  workspace.Parent = game
  script = __makeInstance("LocalScript", "Script")
  loadstring = loadstring or function(src)
    if type(src) ~= "string" or src == "" then
      return function() end
    end
    return load(src)
  end

  -- Roblox global utilities
  typeof = typeof or function(v)
    if type(v) == "table" and v._type then return v._type end
    if type(v) == "table" and v.ClassName then return "Instance" end
    return type(v)
  end
  tick = tick or function() return os.clock() end
  warn = function(...)
    local args = {...}
    local parts = {}
    for i = 1, #args do parts[i] = tostring(args[i]) end
    print("[WARN] " .. table.concat(parts, " "))
  end
  wait = function(t) return tonumber(t) or 0.016 end
  spawn = function(fn) if type(fn) == "function" then pcall(fn) end end
  delay = function(_, fn) if type(fn) == "function" then pcall(fn) end end
  task = {
    wait = wait,
    spawn = function(fn, ...) if type(fn) == "function" then pcall(fn, ...) end end,
    defer = function(fn, ...) if type(fn) == "function" then pcall(fn, ...) end end,
    delay = function(_, fn, ...) if type(fn) == "function" then pcall(fn, ...) end end,
    cancel = function() end,
  }
  getgenv = function() return _G end
  getrenv = function() return _G end
  gethui = function() return __getService("CoreGui") end
  get_hidden_gui = gethui
  protectgui = function() end
  syn = { protect_gui = function() end }
  cloneref = function(x) return x end
  identifyexecutor = function() return "PRO LUA Sandbox", "1.0" end
  sethiddenproperty = function() __mark() end
  gethiddenproperty = function() return nil end
  getinstances = function() return __rb_instances end
  getnilinstances = function() return {} end
  hookfunction = function(fn) return fn end
  hookmetamethod = function(_, _, fn) return fn end
  newcclosure = function(fn) return fn end
  checkcaller = function() return true end
  getnamecallmethod = function() return "" end
  isrbxactive = function() return true end
  setfpscap = function() end
  getfpscap = function() return 60 end
  fireclickdetector = function() end
  firetouchinterest = function() end
  firesignal = function() end
  getconnections = function() return {} end
  Drawing = {
    new = function(kind)
      __mark()
      local d = { _kind = kind, Visible = true, Color = Color3.new(0, 1, 0.33), Position = Vector2.new(0, 0), Size = Vector2.new(100, 40), Text = "", Thickness = 1, Transparency = 1, Filled = false, Remove = function(self) self.Visible = false end }
      table.insert(__rb_drawing, d)
      return d
    end
  }

  local function __c3(c, fb)
    if type(c) == "table" and c.R ~= nil then
      return { r = c.R, g = c.G, b = c.B }
    end
    return fb
  end

  local function __udim(u, fs, fo)
    if type(u) == "table" and u.Scale ~= nil then
      return { s = u.Scale, o = u.Offset }
    end
    return { s = fs or 0, o = fo or 0 }
  end

  -- Click trigger invoked when user clicks a simulated Roblox TextButton
  function __prolua_rb_click(id)
    for _, inst in ipairs(__rb_instances) do
      if inst._id == id then
        if inst._events then
          if inst._events.MouseButton1Click then inst._events.MouseButton1Click:Fire() end
          if inst._events.Activated then inst._events.Activated:Fire() end
        end
        return true
      end
    end
    return false
  end

  function __prolua_rb_used()
    return __rb_used
  end

  function __prolua_rb_step(dt)
    for _, fn in ipairs(__rb_stepped) do
      pcall(fn, dt)
    end
  end

  function __prolua_rb_snapshot()
    local lightingSvc = __rb_services["Lighting"]
    local lighting = {
      brightness = lightingSvc and (tonumber(lightingSvc.Brightness) or 2) or 2,
      clockTime = lightingSvc and (tonumber(lightingSvc.ClockTime) or 14) or 14,
      ambient = lightingSvc and __c3(lightingSvc.Ambient, { r = 0.27, g = 0.27, b = 0.31 }) or { r = 0.27, g = 0.27, b = 0.31 },
      outdoorAmbient = lightingSvc and __c3(lightingSvc.OutdoorAmbient, { r = 0.5, g = 0.5, b = 0.55 }) or { r = 0.5, g = 0.5, b = 0.55 },
      colorShiftTop = lightingSvc and __c3(lightingSvc.ColorShift_Top, { r = 1, g = 0.96, b = 0.88 }) or { r = 1, g = 0.96, b = 0.88 },
      fogColor = lightingSvc and __c3(lightingSvc.FogColor, { r = 0.75, g = 0.75, b = 0.8 }) or { r = 0.75, g = 0.75, b = 0.8 },
      fogEnd = lightingSvc and (tonumber(lightingSvc.FogEnd) or 1000) or 1000,
      exposure = lightingSvc and (tonumber(lightingSvc.ExposureCompensation) or 0) or 0,
    }

    local effects = {
      ccBrightness = 0,
      ccContrast = 0,
      ccSaturation = 0,
      tint = { r = 1, g = 1, b = 1 },
      bloomIntensity = 0,
      bloomSize = 0,
      blurSize = 0,
      sunRaysIntensity = 0,
      atmosphereDensity = 0,
      atmosphereColor = { r = 0.78, g = 0.78, b = 0.8 },
      effectCount = 0,
    }

    local guiNodes = {}

    for _, inst in ipairs(__rb_instances) do
      if not inst._destroyed then
        local cn = inst.ClassName
        if inst.Enabled ~= false then
          if cn == "ColorCorrectionEffect" then
            effects.ccBrightness = effects.ccBrightness + (tonumber(inst.Brightness) or 0)
            effects.ccContrast = effects.ccContrast + (tonumber(inst.Contrast) or 0)
            effects.ccSaturation = effects.ccSaturation + (tonumber(inst.Saturation) or 0)
            effects.tint = __c3(inst.TintColor, effects.tint)
            effects.effectCount = effects.effectCount + 1
          elseif cn == "BloomEffect" then
            effects.bloomIntensity = effects.bloomIntensity + (tonumber(inst.Intensity) or 0)
            effects.bloomSize = math.max(effects.bloomSize, tonumber(inst.Size) or 0)
            effects.effectCount = effects.effectCount + 1
          elseif cn == "BlurEffect" then
            effects.blurSize = math.max(effects.blurSize, tonumber(inst.Size) or 0)
            effects.effectCount = effects.effectCount + 1
          elseif cn == "SunRaysEffect" then
            effects.sunRaysIntensity = effects.sunRaysIntensity + (tonumber(inst.Intensity) or 0)
            effects.effectCount = effects.effectCount + 1
          elseif cn == "Atmosphere" then
            effects.atmosphereDensity = math.max(effects.atmosphereDensity, tonumber(inst.Density) or 0)
            effects.atmosphereColor = __c3(inst.Color, effects.atmosphereColor)
            effects.effectCount = effects.effectCount + 1
          elseif cn == "DepthOfFieldEffect" or cn == "Sky" then
            effects.effectCount = effects.effectCount + 1
          end
        end

        if (cn == "Frame" or cn == "TextLabel" or cn == "TextButton" or cn == "TextBox") and inst.Visible ~= false then
          local sz = inst.Size
          local pos = inst.Position
          local ap = inst.AnchorPoint
          local radius = 0
          if type(inst.CornerRadius) == "table" and inst.CornerRadius.Offset then
            radius = tonumber(inst.CornerRadius.Offset) or 0
          end
          table.insert(guiNodes, {
            id = inst._id,
            className = cn,
            text = tostring(inst.Text or ""),
            textSize = tonumber(inst.TextSize) or 13,
            textColor = __c3(inst.TextColor3, { r = 0.92, g = 0.98, b = 0.94 }),
            bgColor = __c3(inst.BackgroundColor3, { r = 0.05, g = 0.09, b = 0.07 }),
            bgTransparency = __clamp(inst.BackgroundTransparency or 0, 0, 1),
            borderColor = __c3(inst.BorderColor3, { r = 0, g = 1, b = 0.33 }),
            borderWidth = tonumber(inst.BorderSizePixel) or 1,
            sizeX = __udim(type(sz) == "table" and sz.X, 0, 160),
            sizeY = __udim(type(sz) == "table" and sz.Y, 0, 36),
            posX = __udim(type(pos) == "table" and pos.X, 0, 20),
            posY = __udim(type(pos) == "table" and pos.Y, 0, 20),
            anchorX = type(ap) == "table" and (tonumber(ap.X) or 0) or 0,
            anchorY = type(ap) == "table" and (tonumber(ap.Y) or 0) or 0,
            radius = radius,
            zIndex = tonumber(inst.ZIndex) or 1,
          })
        end
      end
    end

    return {
      lighting = lighting,
      effects = effects,
      gui = guiNodes,
      notes = __rb_sandbox_notes,
    }
  end

  function __prolua_rb_has_stepped()
    return #__rb_stepped > 0
  end

  local function __json_esc(s)
    s = tostring(s)
    s = s:gsub("\\\\", "\\\\\\\\")
    s = s:gsub('"', '\\\\"')
    s = s:gsub("\\r", "\\\\r")
    s = s:gsub("\\n", "\\\\n")
    s = s:gsub("\\t", "\\\\t")
    return '"' .. s .. '"'
  end

  local function __json_val(v)
    local tv = type(v)
    if v == nil then
      return "null"
    elseif tv == "boolean" then
      return v and "true" or "false"
    elseif tv == "number" then
      if v ~= v or v == math.huge or v == -math.huge then
        return "0"
      end
      return tostring(v)
    elseif tv == "string" then
      return __json_esc(v)
    elseif tv == "table" then
      local n = #v
      local isArr = true
      if n == 0 then
        for _ in pairs(v) do
          isArr = false
          break
        end
      else
        local count = 0
        for _ in pairs(v) do count = count + 1 end
        if count ~= n then isArr = false end
      end
      if isArr then
        local out = {}
        for i = 1, n do out[i] = __json_val(v[i]) end
        return "[" .. table.concat(out, ",") .. "]"
      else
        local out = {}
        for k, val in pairs(v) do
          table.insert(out, __json_esc(k) .. ":" .. __json_val(val))
        end
        return "{" .. table.concat(out, ",") .. "}"
      end
    end
    return __json_esc(tostring(v))
  end

  function __prolua_rb_snapshot_json()
    return __json_val(__prolua_rb_snapshot())
  end
end
`;
